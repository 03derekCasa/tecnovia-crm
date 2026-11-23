-- =====================================================================
-- 0022 - Web pages history: save a version, restore into the draft, roll back a publish, list revisions
-- Editors (can_manage_web) save versions and read the history; only ADMIN restores a revision into the draft or rolls
-- the public page back to the previous published revision. Every write is a security definer RPC (authenticated has
-- only SELECT on web_pages, see 0016). Revisions are immutable: a restore never edits one, it adds new rows.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- Spec: docs/superpowers/specs/2026-11-16-web-pages-design.md (sections 9, 11, 16)
-- =====================================================================

-- Who last changed the draft and when. updated_by/updated_at also move on publish, unpublish, preview link and
-- rollback, so the editor conflict message reads these instead. Kept by a trigger on every draft_version change (and
-- on insert), so no RPC has to set them.
alter table public.web_pages
  add column if not exists draft_updated_by uuid references auth.users(id) on delete set null,
  add column if not exists draft_updated_at timestamptz;

-- One-time backfill: rows written before this migration take their last known change.
update public.web_pages
set draft_updated_at = updated_at, draft_updated_by = updated_by
where draft_updated_at is null;

create or replace function private.web_pages_set_draft_updated()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.draft_updated_by := coalesce(new.draft_updated_by, auth.uid());
    new.draft_updated_at := coalesce(new.draft_updated_at, now());
  elsif new.draft_version is distinct from old.draft_version then
    new.draft_updated_by := auth.uid();
    new.draft_updated_at := now();
  end if;
  return new;
end;
$$;

revoke execute on function private.web_pages_set_draft_updated() from public, anon, authenticated;

drop trigger if exists web_pages_set_draft_updated on public.web_pages;
create trigger web_pages_set_draft_updated
  before insert or update on public.web_pages
  for each row execute function private.web_pages_set_draft_updated();

-- Display name of a profile: "first last", or the email when both names are empty. Internal helper of the security
-- definer RPCs below (they run as the owner): not executable by API roles.
create or replace function private.profile_display_name(p_user_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email)
  from public.profiles p
  where p.id = p_user_id;
$$;

revoke execute on function private.profile_display_name(uuid) from public, anon, authenticated;

-- Snapshots the current draft as a `saved` revision. The draft and its version do not change, so saving never
-- conflicts with the editor's autosave; the expected version only guarantees the editor saves what they are looking at.
create or replace function public.save_web_page_revision(p_page_id uuid, p_expected_version int)
returns uuid
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_page public.web_pages%rowtype;
  v_revision_id uuid;
begin
  if not public.can_manage_web() then
    raise exception 'No tienes permiso para gestionar páginas web' using errcode = 'P0001';
  end if;

  select * into v_page from public.web_pages where id = p_page_id for update;
  if not found then
    raise exception 'La landing no existe.' using errcode = 'P0001';
  end if;
  if v_page.status = 'archived' then
    raise exception 'No se puede guardar una versión de una landing archivada.' using errcode = 'P0001';
  end if;
  if v_page.draft_version <> p_expected_version then
    raise exception 'Otra persona ha modificado esta landing. Recarga para ver los cambios.' using errcode = 'P0001';
  end if;

  -- clock_timestamp(): rows written in one transaction must still order by creation time.
  insert into public.web_page_revisions (page_id, document, template, palette, kind, created_by, created_at)
  values (p_page_id, v_page.draft_document, v_page.template, v_page.palette, 'saved', auth.uid(), clock_timestamp())
  returning id into v_revision_id;

  return v_revision_id;
end;
$$;

revoke execute on function public.save_web_page_revision(uuid, int) from public, anon;
grant execute on function public.save_web_page_revision(uuid, int) to authenticated;

-- Replaces the draft with p_document (the revision's document, already normalised by the caller) and the template and
-- palette of the revision. The draft being replaced is kept in the history as a `saved` revision unless the newest
-- revision already holds exactly that content. Returns the new draft_version.
create or replace function public.restore_web_page_revision(
  p_page_id uuid,
  p_revision_id uuid,
  p_expected_version int,
  p_document jsonb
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
  v_revision public.web_page_revisions%rowtype;
begin
  if not public.is_admin() then
    raise exception 'El usuario no puede restaurar versiones.' using errcode = 'P0001';
  end if;

  select * into v_page from public.web_pages where id = p_page_id for update;
  if not found then
    raise exception 'La landing no existe.' using errcode = 'P0001';
  end if;
  if v_page.status = 'archived' then
    raise exception 'No se puede restaurar una versión en una landing archivada.' using errcode = 'P0001';
  end if;
  if v_page.draft_version <> p_expected_version then
    raise exception 'Otra persona ha modificado esta landing. Recarga para ver los cambios.' using errcode = 'P0001';
  end if;

  select * into v_revision from public.web_page_revisions where id = p_revision_id and page_id = p_page_id;
  if not found then
    raise exception 'La versión no pertenece a esta landing.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_document) is distinct from 'object' then
    raise exception 'Esta versión no se puede restaurar porque su contenido ya no es válido.' using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from (
      select r.document, r.template, r.palette
      from public.web_page_revisions r
      where r.page_id = p_page_id
      order by r.created_at desc, r.id desc
      limit 1
    ) newest
    where newest.document = v_page.draft_document
      and newest.template = v_page.template
      and newest.palette = v_page.palette
  ) then
    insert into public.web_page_revisions (page_id, document, template, palette, kind, created_by, created_at)
    values (p_page_id, v_page.draft_document, v_page.template, v_page.palette, 'saved', v_uid, clock_timestamp());
  end if;

  update public.web_pages
  set draft_document = p_document,
      template = v_revision.template,
      palette = v_revision.palette,
      draft_version = draft_version + 1,
      updated_by = v_uid
  where id = p_page_id;

  insert into public.web_page_revisions (page_id, document, template, palette, kind, created_by, created_at)
  values (p_page_id, p_document, v_revision.template, v_revision.palette, 'restored', v_uid, clock_timestamp());

  insert into public.web_page_events (page_id, action, revision_id, actor_id)
  values (p_page_id, 'restore', p_revision_id, v_uid);

  return v_page.draft_version + 1;
end;
$$;

revoke execute on function public.restore_web_page_revision(uuid, uuid, int, jsonb) from public, anon;
grant execute on function public.restore_web_page_revision(uuid, uuid, int, jsonb) to authenticated;

-- Points the public page back at the previous published revision. The previous pointer is cleared, so only one step
-- back is possible until the next publish.
create or replace function public.rollback_web_page_publish(p_page_id uuid)
returns uuid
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
    raise exception 'El usuario no puede volver a una versión anterior.' using errcode = 'P0001';
  end if;

  select * into v_page from public.web_pages where id = p_page_id for update;
  if not found then
    raise exception 'La landing no existe.' using errcode = 'P0001';
  end if;
  if v_page.status <> 'published' then
    raise exception 'Solo se puede volver atrás con la landing publicada.' using errcode = 'P0001';
  end if;
  if v_page.previous_published_revision_id is null then
    raise exception 'No hay una versión publicada anterior.' using errcode = 'P0001';
  end if;

  update public.web_pages
  set published_revision_id = v_page.previous_published_revision_id,
      previous_published_revision_id = null,
      updated_by = v_uid
  where id = p_page_id;

  insert into public.web_page_events (page_id, action, revision_id, actor_id)
  values (p_page_id, 'rollback', v_page.previous_published_revision_id, v_uid);

  return v_page.previous_published_revision_id;
end;
$$;

revoke execute on function public.rollback_web_page_publish(uuid) from public, anon;
grant execute on function public.rollback_web_page_publish(uuid) to authenticated;

-- History of a page, newest first, without the documents (the list only needs metadata).
create or replace function public.list_web_page_revisions(p_page_id uuid)
returns table (id uuid, kind text, template text, palette text, created_at timestamptz, author_name text)
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
begin
  if not public.can_manage_web() then
    raise exception 'No tienes permiso para gestionar páginas web' using errcode = 'P0001';
  end if;

  return query
  select r.id, r.kind, r.template, r.palette, r.created_at, private.profile_display_name(r.created_by)
  from public.web_page_revisions r
  where r.page_id = p_page_id
  order by r.created_at desc, r.id desc
  limit 200;
end;
$$;

revoke execute on function public.list_web_page_revisions(uuid) from public, anon;
grant execute on function public.list_web_page_revisions(uuid) to authenticated;

-- Who changed the draft last and when (shown in the editor conflict message).
create or replace function public.web_page_last_change(p_page_id uuid)
returns table (author_name text, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
begin
  if not public.can_manage_web() then
    raise exception 'No tienes permiso para gestionar páginas web' using errcode = 'P0001';
  end if;

  return query
  select private.profile_display_name(p.draft_updated_by), p.draft_updated_at
  from public.web_pages p
  where p.id = p_page_id;
end;
$$;

revoke execute on function public.web_page_last_change(uuid) from public, anon;
grant execute on function public.web_page_last_change(uuid) to authenticated;

notify pgrst, 'reload schema';
