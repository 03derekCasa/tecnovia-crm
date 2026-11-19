-- =====================================================================
-- 0019 - Web pages editor: draft save and design change RPCs
-- Editors (can_manage_web) write the draft through these versioned security definer RPCs (authenticated has only
-- SELECT on web_pages, see 0016). The published revision is never touched: only publish snapshots the draft.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- Spec: docs/superpowers/specs/2026-11-16-web-pages-design.md (sections 10, 11, 16.7)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Constraints
-- ---------------------------------------------------------------------

alter table public.web_page_events drop constraint if exists web_page_events_action_check;
alter table public.web_page_events add constraint web_page_events_action_check
  check (action in ('publish', 'unpublish', 'rollback', 'restore', 'archive', 'slug_change', 'settings',
    'preview_link', 'design'));

-- ---------------------------------------------------------------------
-- 2) Functions
-- ---------------------------------------------------------------------

-- Replaces draft_document entirely (autosave and manual save). Not audited: drafts change constantly. The caller
-- sends the draft_version it read and gets the new one.
create or replace function public.save_web_page_draft(
  p_page_id uuid,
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
  v_page public.web_pages%rowtype;
begin
  if not public.can_manage_web() then
    raise exception 'No tienes permiso para gestionar páginas web' using errcode = 'P0001';
  end if;

  select * into v_page from public.web_pages where id = p_page_id for update;
  if not found then
    raise exception 'La landing no existe.' using errcode = 'P0001';
  end if;
  if v_page.status = 'archived' then
    raise exception 'No se puede editar una landing archivada.' using errcode = 'P0001';
  end if;
  if v_page.draft_version <> p_expected_version then
    raise exception 'Otra persona ha modificado esta landing. Recarga para ver los cambios.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_document) is distinct from 'object' then
    raise exception 'El contenido de la landing no es válido.' using errcode = 'P0001';
  end if;

  update public.web_pages
  set draft_document = p_document,
      draft_version = draft_version + 1,
      updated_by = auth.uid()
  where id = p_page_id;

  return v_page.draft_version + 1;
end;
$$;

revoke execute on function public.save_web_page_draft(uuid, int, jsonb) from public, anon;
grant execute on function public.save_web_page_draft(uuid, int, jsonb) to authenticated;

-- Sets template, palette and the draft adapted to them in one write, so the three never disagree. Template and
-- palette are validated by the web_pages check constraints. Logs `design` with the from/to of both.
create or replace function public.change_web_page_design(
  p_page_id uuid,
  p_expected_version int,
  p_template text,
  p_palette text,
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
begin
  if not public.can_manage_web() then
    raise exception 'No tienes permiso para gestionar páginas web' using errcode = 'P0001';
  end if;

  select * into v_page from public.web_pages where id = p_page_id for update;
  if not found then
    raise exception 'La landing no existe.' using errcode = 'P0001';
  end if;
  if v_page.status = 'archived' then
    raise exception 'No se puede editar una landing archivada.' using errcode = 'P0001';
  end if;
  if v_page.draft_version <> p_expected_version then
    raise exception 'Otra persona ha modificado esta landing. Recarga para ver los cambios.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_document) is distinct from 'object' then
    raise exception 'El contenido de la landing no es válido.' using errcode = 'P0001';
  end if;

  update public.web_pages
  set template = p_template,
      palette = p_palette,
      draft_document = p_document,
      draft_version = draft_version + 1,
      updated_by = v_uid
  where id = p_page_id;

  insert into public.web_page_events (page_id, action, details, actor_id)
  values (p_page_id, 'design', jsonb_build_object(
    'template', jsonb_build_object('from', v_page.template, 'to', p_template),
    'palette', jsonb_build_object('from', v_page.palette, 'to', p_palette)
  ), v_uid);

  return v_page.draft_version + 1;
end;
$$;

revoke execute on function public.change_web_page_design(uuid, int, text, text, jsonb) from public, anon;
grant execute on function public.change_web_page_design(uuid, int, text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
