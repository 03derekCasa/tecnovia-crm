-- =========================================================
-- Tecnovia CRM v2.4.2
-- Restore the request -> opportunity triggers from migration 0004
-- =========================================================
-- Why: in the live database the functions and triggers created by 0004 (sections 4 and 5) are
-- missing, so a new public request got no opportunity and linking a contact to a request did
-- not update the opportunity. This file recreates them. Migrations 0001-0009 are untouched.
--
-- How to run (Supabase SQL Editor, role postgres):
--   1. Take a backup first (Supabase backup / pg_dump).
--   2. Dry run: paste this file between `begin;` and `rollback;` and confirm it completes.
--   3. Run the real file (no begin/rollback). It is idempotent and safe to re-run.
--
-- Missing opportunities are deliberately NOT backfilled: admins can delete an opportunity and
-- restore it later, so recreating them would undo deliberate deletions.

-- 1) The ON CONFLICT clause below needs this index (same name and definition as 0004).
create unique index if not exists opportunities_request_id_unique
  on public.opportunities(request_id)
  where request_id is not null;

-- 2) Every new request creates its opportunity.
create or replace function public.create_opportunity_from_request()
returns trigger
language plpgsql
set search_path = public
set statement_timeout = '5s'
as $$
begin
  insert into public.opportunities (
    title,
    contact_id,
    company_id,
    request_id,
    owner_id,
    stage,
    value,
    currency,
    probability,
    notes,
    position,
    created_at,
    updated_at
  ) values (
    new.subject,
    new.contact_id,
    new.company_id,
    new.id,
    null,
    'NEW',
    500,
    'EUR',
    10,
    null,
    0,
    new.created_at,
    now()
  )
  on conflict (request_id) where request_id is not null do nothing;

  return new;
end;
$$;

drop trigger if exists requests_create_opportunity on public.requests;
create trigger requests_create_opportunity
after insert on public.requests
for each row
execute function public.create_opportunity_from_request();

-- 3) Linking the request to a contact or company keeps the opportunity in sync.
create or replace function public.sync_opportunity_from_request()
returns trigger
language plpgsql
set search_path = public
set statement_timeout = '5s'
as $$
begin
  update public.opportunities
  set
    title = new.subject,
    contact_id = new.contact_id,
    company_id = new.company_id,
    updated_at = now()
  where request_id = new.id;

  return new;
end;
$$;

drop trigger if exists requests_sync_opportunity on public.requests;
create trigger requests_sync_opportunity
after update of subject, contact_id, company_id on public.requests
for each row
execute function public.sync_opportunity_from_request();

-- 4) One-off alignment of opportunities whose contact or company drifted while the triggers
-- were missing. Titles are left alone.
update public.opportunities o
set contact_id = r.contact_id,
    company_id = r.company_id,
    updated_at = now()
from public.requests r
where o.request_id = r.id
  and (o.contact_id is distinct from r.contact_id
       or o.company_id is distinct from r.company_id);

notify pgrst, 'reload schema';
