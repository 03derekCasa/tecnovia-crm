-- =====================================================================
-- 0020 - Web pages media: storage buckets and media row columns
-- web-media (private) keeps the uploaded originals and variants of a draft; web-public (public) receives the files a
-- published revision needs. No storage.objects policies for anon/authenticated: all storage access is server-side with
-- the service role (as the HR buckets in 0002). web_media keeps the RLS of 0016.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres); limits are enforced again on every run.
-- Spec: docs/superpowers/specs/2026-11-16-web-pages-design.md (section 10)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Buckets
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('web-media', 'web-media', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('web-public', 'web-public', true, null, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------
-- 2) Media columns
-- ---------------------------------------------------------------------

-- Default alt text suggested when the image is reused in a section.
alter table public.web_media add column if not exists alt text not null default '';
alter table public.web_media add column if not exists original_name text;

alter table public.web_media drop constraint if exists web_media_original_name_check;
alter table public.web_media add constraint web_media_original_name_check
  check (char_length(original_name) <= 200);

notify pgrst, 'reload schema';
