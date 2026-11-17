-- =====================================================================
-- 0016 - Web pages (landing page builder): permission flag, tables, RLS, create RPC
-- Pages keep an editable draft document; revisions are immutable snapshots and the public page reads only the
-- published one. Templates and palettes are code constants (lib/web/), mirrored here as check constraints.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- Spec: docs/superpowers/specs/2026-11-16-web-pages-design.md
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Permission flag and helper
-- ---------------------------------------------------------------------

-- Only ADMIN can change it (profiles_admin_update). ADMIN implies it.
alter table public.profiles add column if not exists can_manage_web boolean not null default false;

create or replace function public.can_manage_web()
returns boolean
language sql
stable
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
  select exists(
    select 1 from public.profiles p
    where p.id = auth.uid() and (p.role = 'ADMIN' or p.can_manage_web)
  );
$$;

revoke execute on function public.can_manage_web() from public, anon;
grant execute on function public.can_manage_web() to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2) Tables
-- ---------------------------------------------------------------------

create table if not exists public.web_pages (
  id uuid primary key default gen_random_uuid(),
  -- Length limits mirror createWebPageSchema (lib/validations/web.ts).
  internal_name text not null check (char_length(btrim(internal_name)) between 3 and 80),
  public_name text not null check (char_length(btrim(public_name)) between 3 and 80),
  objective text check (char_length(objective) <= 300),
  campaign text check (char_length(campaign) <= 80),
  -- Mirrors slugSchema (lib/web/slug.ts), reserved words included.
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 60
      and slug not in ('preview', 'admin', 'api', 'login', 'new')),
  template text not null check (template in ('services', 'product', 'campaign')),
  palette text not null check (palette in ('corporate_blue', 'natural_earth', 'creative_pulse')),
  status text not null default 'draft' check (status in ('draft', 'published', 'unpublished', 'archived')),
  draft_document jsonb not null,
  -- Optimistic concurrency: every draft write sends the version it read and bumps it.
  draft_version int not null default 1 check (draft_version > 0),
  published_revision_id uuid,
  previous_published_revision_id uuid,
  preview_token text unique,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Immutable: no update/delete policies or grants (see RLS below).
create table if not exists public.web_page_revisions (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.web_pages(id) on delete cascade,
  document jsonb not null,
  template text not null check (template in ('services', 'product', 'campaign')),
  palette text not null check (palette in ('corporate_blue', 'natural_earth', 'creative_pulse')),
  kind text not null check (kind in ('saved', 'published', 'restored')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  -- Target of the composite FKs below: a page can only point at its own revisions.
  unique (id, page_id)
);

-- The page <-> revision cycle: added after both tables exist.
do $$ begin
  alter table public.web_pages
    add constraint web_pages_published_revision_fkey
    foreign key (published_revision_id, id) references public.web_page_revisions(id, page_id);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.web_pages
    add constraint web_pages_previous_published_revision_fkey
    foreign key (previous_published_revision_id, id) references public.web_page_revisions(id, page_id);
exception when duplicate_object then null; end $$;

-- Documents reference media by id; files live in Storage (private web-media, public web-public on publish).
create table if not exists public.web_media (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.web_pages(id) on delete cascade,
  storage_path text not null,
  -- Per ratio and width WebP variant paths.
  variants jsonb not null default '{}'::jsonb,
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  width int not null check (width > 0),
  height int not null check (height > 0),
  bytes int not null check (bytes > 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Audit of publication-level actions.
create table if not exists public.web_page_events (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.web_pages(id) on delete cascade,
  action text not null check (action in ('publish', 'unpublish', 'rollback', 'restore', 'archive', 'slug_change')),
  revision_id uuid,
  -- Action-specific data, e.g. {"from": "old-slug", "to": "new-slug"} for slug_change.
  details jsonb not null default '{}'::jsonb,
  actor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  -- Like the web_pages pointers: an event can only reference a revision of its own page.
  constraint web_page_events_revision_id_page_id_fkey
    foreign key (revision_id, page_id) references public.web_page_revisions(id, page_id)
);

-- Leads that came in through a landing form; the request is the record that matters.
create table if not exists public.web_form_submissions (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.web_pages(id) on delete cascade,
  revision_id uuid,
  request_id uuid not null references public.requests(id) on delete cascade,
  template text not null check (template in ('services', 'product', 'campaign')),
  palette text not null check (palette in ('corporate_blue', 'natural_earth', 'creative_pulse')),
  campaign text,
  created_at timestamptz not null default now(),
  -- A submission can only reference a revision of its own page.
  constraint web_form_submissions_revision_id_page_id_fkey
    foreign key (revision_id, page_id) references public.web_page_revisions(id, page_id)
);

create index if not exists web_page_revisions_page_idx on public.web_page_revisions (page_id, created_at desc);
create index if not exists web_media_page_idx on public.web_media (page_id);
create index if not exists web_page_events_page_idx on public.web_page_events (page_id, created_at desc);
create index if not exists web_form_submissions_page_idx on public.web_form_submissions (page_id, created_at desc);
create index if not exists web_form_submissions_request_idx on public.web_form_submissions (request_id);

drop trigger if exists web_pages_set_updated_at on public.web_pages;
create trigger web_pages_set_updated_at
  before update on public.web_pages
  for each row execute procedure set_updated_at();

-- ---------------------------------------------------------------------
-- 3) RLS and grants
-- ---------------------------------------------------------------------

alter table public.web_pages enable row level security;
alter table public.web_page_revisions enable row level security;
alter table public.web_media enable row level security;
alter table public.web_page_events enable row level security;
alter table public.web_form_submissions enable row level security;

drop policy if exists "web_pages_select" on public.web_pages;
drop policy if exists "web_media_select" on public.web_media;
drop policy if exists "web_media_insert" on public.web_media;
drop policy if exists "web_media_update" on public.web_media;
drop policy if exists "web_page_revisions_select" on public.web_page_revisions;
drop policy if exists "web_pages_select_published" on public.web_pages;
drop policy if exists "web_page_revisions_select_published" on public.web_page_revisions;
drop policy if exists "web_page_events_select" on public.web_page_events;
drop policy if exists "web_form_submissions_select" on public.web_form_submissions;

-- Read-only: every page write (create, save, publish, ...) goes through security definer RPCs, which enforce the
-- per-action permission, status transitions, slug lock and draft_version. Pages are archived, never hard-deleted.
create policy "web_pages_select" on public.web_pages
  for select to authenticated using (public.can_manage_web());

create policy "web_media_select" on public.web_media
  for select to authenticated using (public.can_manage_web());
create policy "web_media_insert" on public.web_media
  for insert to authenticated with check (public.can_manage_web());
create policy "web_media_update" on public.web_media
  for update to authenticated using (public.can_manage_web()) with check (public.can_manage_web());

-- Read-only: written only by security definer RPCs (table owner).
create policy "web_page_revisions_select" on public.web_page_revisions
  for select to authenticated using (public.can_manage_web());
create policy "web_page_events_select" on public.web_page_events
  for select to authenticated using (public.can_manage_web());
create policy "web_form_submissions_select" on public.web_form_submissions
  for select to authenticated using (public.can_manage_web());

-- The public landing route (/p/[slug]) reads its snapshot with the anon client: anon sees only the revision that is
-- the published_revision_id of a published page. The subquery needs anon to see published pages, limited by the
-- column grant below to the two columns the check uses (never the draft or the preview token).
create policy "web_pages_select_published" on public.web_pages
  for select to anon using (status = 'published');
create policy "web_page_revisions_select_published" on public.web_page_revisions
  for select to anon using (
    exists (
      select 1 from public.web_pages p
      where p.published_revision_id = web_page_revisions.id and p.status = 'published'
    )
    -- Defence in depth: only snapshots made by the publish RPC.
    and kind = 'published'
  );

revoke all on public.web_pages, public.web_page_revisions, public.web_media, public.web_page_events,
  public.web_form_submissions from public, anon, authenticated;
grant select, insert, update on public.web_media to authenticated;
grant select on public.web_pages, public.web_page_revisions, public.web_page_events, public.web_form_submissions
  to authenticated;
-- These two anon grants are the entire public surface of the web tables (the revoke above removes Supabase's default
-- anon grants). Later phases (forms, media) must widen it deliberately, with their own policies and tests.
grant select on public.web_page_revisions to anon;
grant select (status, published_revision_id) on public.web_pages to anon;

-- Web editors need the company trade name (wizard "Empresa", landing consent text) even without sales flags.
drop policy if exists "company_settings_select_web" on public.company_settings;
create policy "company_settings_select_web" on public.company_settings
  for select to authenticated using (public.can_manage_web());

-- ---------------------------------------------------------------------
-- 4) Functions
-- ---------------------------------------------------------------------

-- Creates a draft page and its first `saved` revision. Slug, template and palette are validated by the table checks.
create or replace function public.create_web_page(
  p_internal_name text,
  p_public_name text,
  p_objective text,
  p_campaign text,
  p_slug text,
  p_template text,
  p_palette text,
  p_document jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_constraint text;
begin
  if not public.can_manage_web() then
    raise exception 'No tienes permiso para gestionar páginas web' using errcode = 'P0001';
  end if;

  begin
    insert into public.web_pages
      (internal_name, public_name, objective, campaign, slug, template, palette, draft_document,
       created_by, updated_by)
    values
      (p_internal_name, p_public_name, nullif(btrim(p_objective), ''), nullif(btrim(p_campaign), ''), p_slug,
       p_template, p_palette, p_document, v_uid, v_uid)
    returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'web_pages_slug_key' then
      raise exception 'Ya existe una landing con ese slug' using errcode = 'P0001';
    end if;
    raise;
  end;

  insert into public.web_page_revisions (page_id, document, template, palette, kind, created_by)
  values (v_id, p_document, p_template, p_palette, 'saved', v_uid);

  return v_id;
end;
$$;

revoke execute on function public.create_web_page(text, text, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.create_web_page(text, text, text, text, text, text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
