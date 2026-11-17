-- =====================================================================
-- 0018 - Web pages publishing: anon slug, revision company name, settings, preview token, publish and unpublish RPCs
-- Editors (can_manage_web) change page settings and create the private preview link; only ADMIN publishes and
-- unpublishes. Every write is a security definer RPC (authenticated has only SELECT on web_pages, see 0016).
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- Spec: docs/superpowers/specs/2026-11-16-web-pages-design.md (sections 9, 11, 16)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Columns, constraints and grants
-- ---------------------------------------------------------------------

-- Snapshotted at publish: the public page needs the trade name (consent text) and anon cannot read company_settings.
alter table public.web_page_revisions add column if not exists company_name text;

alter table public.web_page_events drop constraint if exists web_page_events_action_check;
alter table public.web_page_events add constraint web_page_events_action_check
  check (action in ('publish', 'unpublish', 'rollback', 'restore', 'archive', 'slug_change', 'settings',
    'preview_link'));

-- The public route /p/[slug] looks the page up by slug and uses the public name as its fallback title. With 0016 the
-- entire anon surface of the web tables is now: web_pages (status, published_revision_id, slug, public_name) of
-- published pages and their published revisions. Never the draft or the preview token.
grant select (slug, public_name) on public.web_pages to anon;

-- ---------------------------------------------------------------------
-- 2) Functions
-- ---------------------------------------------------------------------

-- Replaces draft_document->'meta' and, while the page was never published, the slug (null keeps it). Logs
-- `slug_change` when the slug changes, `settings` otherwise. Versioned like every draft write: the caller sends the
-- draft_version it read and gets the new one.
create or replace function public.update_web_page_settings(
  p_page_id uuid,
  p_expected_version int,
  p_meta jsonb,
  p_slug text
)
returns int
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_uid uuid := auth.uid();
  v_page public.web_pages%rowtype;
  v_slug text;
  v_action text := 'settings';
  v_details jsonb := '{}'::jsonb;
  v_constraint text;
begin
  if not public.can_manage_web() then
    raise exception 'No tienes permiso para gestionar páginas web' using errcode = 'P0001';
  end if;

  select * into v_page from public.web_pages where id = p_page_id for update;
  if not found then
    raise exception 'La landing no existe.' using errcode = 'P0001';
  end if;
  if v_page.draft_version <> p_expected_version then
    raise exception 'Otra persona ha modificado esta landing. Recarga para ver los cambios.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_meta) is distinct from 'object' then
    raise exception 'Los ajustes de la landing no son válidos.' using errcode = 'P0001';
  end if;

  -- A null slug keeps the current one.
  v_slug := coalesce(p_slug, v_page.slug);
  if v_slug <> v_page.slug then
    -- Locked after the first publish (spec 16.8): the slug has been public, changing it means a new landing.
    if v_page.published_revision_id is not null or exists (
      select 1 from public.web_page_revisions r where r.page_id = p_page_id and r.kind = 'published'
    ) then
      raise exception 'El slug no se puede cambiar después de publicar.' using errcode = 'P0001';
    end if;
    v_action := 'slug_change';
    v_details := jsonb_build_object('slug', jsonb_build_object('from', v_page.slug, 'to', v_slug));
  end if;

  begin
    update public.web_pages
    set slug = v_slug,
        draft_document = jsonb_set(draft_document, '{meta}', p_meta),
        draft_version = draft_version + 1,
        updated_by = v_uid
    where id = p_page_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'web_pages_slug_key' then
      raise exception 'Ya existe una landing con ese slug' using errcode = 'P0001';
    end if;
    raise;
  end;

  insert into public.web_page_events (page_id, action, details, actor_id)
  values (p_page_id, v_action, v_details, v_uid);

  return v_page.draft_version + 1;
end;
$$;

revoke execute on function public.update_web_page_settings(uuid, int, jsonb, text) from public, anon;
grant execute on function public.update_web_page_settings(uuid, int, jsonb, text) to authenticated;

-- Sets and returns a new random preview token (64 hex chars); calling again rotates it, invalidating the old link.
-- Two v4 UUIDs (pg_catalog, no pgcrypto schema dependency) give 244 random bits.
create or replace function public.create_web_page_preview_token(p_page_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.can_manage_web() then
    raise exception 'No tienes permiso para gestionar páginas web' using errcode = 'P0001';
  end if;

  update public.web_pages set preview_token = v_token, updated_by = v_uid where id = p_page_id;
  if not found then
    raise exception 'La landing no existe.' using errcode = 'P0001';
  end if;

  -- The token itself is never logged.
  insert into public.web_page_events (page_id, action, actor_id) values (p_page_id, 'preview_link', v_uid);

  return v_token;
end;
$$;

revoke execute on function public.create_web_page_preview_token(uuid) from public, anon;
grant execute on function public.create_web_page_preview_token(uuid) to authenticated;

-- Snapshots the current draft as a `published` revision and points the page at it, keeping the previous pointer
-- for rollback. p_expected_version guarantees the admin publishes the draft they validated. The company trade name is
-- snapshotted from company_settings.
drop function if exists public.publish_web_page(uuid, int, text);
create or replace function public.publish_web_page(p_page_id uuid, p_expected_version int)
returns uuid
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_uid uuid := auth.uid();
  v_page public.web_pages%rowtype;
  v_revision_id uuid;
begin
  if not public.is_admin() then
    raise exception 'El usuario no puede publicar.' using errcode = 'P0001';
  end if;

  select * into v_page from public.web_pages where id = p_page_id for update;
  if not found then
    raise exception 'La landing no existe.' using errcode = 'P0001';
  end if;
  if v_page.status = 'archived' then
    raise exception 'No se puede publicar una landing archivada.' using errcode = 'P0001';
  end if;
  if v_page.draft_version <> p_expected_version then
    raise exception 'Otra persona ha modificado esta landing. Recarga para ver los cambios.' using errcode = 'P0001';
  end if;

  insert into public.web_page_revisions (page_id, document, template, palette, kind, company_name, created_by)
  values (p_page_id, v_page.draft_document, v_page.template, v_page.palette, 'published',
    (select nullif(btrim(cs.trade_name), '') from public.company_settings cs), v_uid)
  returning id into v_revision_id;

  update public.web_pages
  set previous_published_revision_id = published_revision_id,
      published_revision_id = v_revision_id,
      status = 'published',
      updated_by = v_uid
  where id = p_page_id;

  insert into public.web_page_events (page_id, action, revision_id, actor_id)
  values (p_page_id, 'publish', v_revision_id, v_uid);

  return v_revision_id;
end;
$$;

revoke execute on function public.publish_web_page(uuid, int) from public, anon;
grant execute on function public.publish_web_page(uuid, int) to authenticated;

-- Hides the public page. The pointers stay so a later publish keeps the rollback history.
create or replace function public.unpublish_web_page(p_page_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_uid uuid := auth.uid();
  v_page public.web_pages%rowtype;
begin
  if not public.is_admin() then
    raise exception 'El usuario no puede despublicar.' using errcode = 'P0001';
  end if;

  select * into v_page from public.web_pages where id = p_page_id for update;
  if not found then
    raise exception 'La landing no existe.' using errcode = 'P0001';
  end if;
  if v_page.status <> 'published' then
    raise exception 'Solo se puede despublicar una landing publicada.' using errcode = 'P0001';
  end if;

  update public.web_pages set status = 'unpublished', updated_by = v_uid where id = p_page_id;

  insert into public.web_page_events (page_id, action, revision_id, actor_id)
  values (p_page_id, 'unpublish', v_page.published_revision_id, v_uid);
end;
$$;

revoke execute on function public.unpublish_web_page(uuid) from public, anon;
grant execute on function public.unpublish_web_page(uuid) to authenticated;

-- Phase 1 drafts could store a seoTitle up to 80 chars; the document schema now caps it at 70.
-- Only drafts are updated: saved revisions are immutable and keep their original seoTitle, so any future
-- restore of a revision must truncate it to 70.
update public.web_pages
set draft_document = jsonb_set(draft_document, '{meta,seoTitle}', to_jsonb(left(draft_document->'meta'->>'seoTitle', 70)))
where char_length(draft_document->'meta'->>'seoTitle') > 70;

notify pgrst, 'reload schema';
