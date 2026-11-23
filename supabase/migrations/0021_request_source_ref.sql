-- =====================================================================
-- 0021 - Requests: source_ref (landing page that originated the lead)
-- A request created from a landing form (source = 'landing') points at its web page; deleting the page keeps the
-- request and clears the reference. Other sources never carry one. No grant changes: anon still cannot read requests
-- or write web_form_submissions; the landing intake runs server-side with the service role.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- Spec: docs/superpowers/specs/2026-11-16-web-pages-design.md
-- =====================================================================

alter table public.requests add column if not exists source_ref uuid references public.web_pages(id) on delete set null;

alter table public.requests drop constraint if exists requests_source_ref_landing_check;
alter table public.requests add constraint requests_source_ref_landing_check
  check (source_ref is null or source = 'landing');

create index if not exists requests_source_ref_idx on public.requests (source_ref) where source_ref is not null;

notify pgrst, 'reload schema';
