-- =====================================================================
-- 0014 - AI agent actions with human approval
-- The daily briefing proposes actions (ai_action_proposals); an admin approves or dismisses each one, and only an
-- approval changes the CRM (a sales_tasks row, a line in opportunities.notes or a stored email draft). Both tables
-- are readable by admins only; every write goes through the security definer RPCs below.
-- start_ai_agent_run / finish_ai_agent_run do not restrict the agent name, so 'customer_email' runs need no change.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- =====================================================================

create table if not exists public.ai_action_proposals (
  id uuid primary key default gen_random_uuid(),
  briefing_id uuid not null references public.ai_daily_sales_briefings(id) on delete cascade,
  run_id uuid references public.ai_agent_runs(id),
  type text not null check (type in ('FOLLOWUP_TASK', 'OPPORTUNITY_NOTE', 'CUSTOMER_EMAIL')),
  title text not null,
  reason text not null,
  payload jsonb not null, -- due_in_days / note_text / email_goal as proposed; draft {subject, body} once prepared
  entity_type text,
  entity_id text,
  url text,
  status text not null default 'PROPOSED' check (status in ('PROPOSED', 'EXECUTED', 'DISMISSED', 'SUPERSEDED')),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  result jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ai_action_proposals_briefing_status_idx on public.ai_action_proposals (briefing_id, status);

create table if not exists public.sales_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  notes text,
  due_date date not null,
  status text not null default 'OPEN' check (status in ('OPEN', 'DONE')),
  entity_type text,
  entity_id text,
  url text,
  source text not null check (source in ('AI', 'MANUAL')),
  proposal_id uuid references public.ai_action_proposals(id) on delete set null,
  created_by uuid references public.profiles(id),
  completed_at timestamptz,
  completed_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists sales_tasks_open_due_idx on public.sales_tasks (due_date) where status = 'OPEN';

alter table public.ai_action_proposals enable row level security;
alter table public.sales_tasks enable row level security;

drop policy if exists ai_action_proposals_select on public.ai_action_proposals;
create policy ai_action_proposals_select on public.ai_action_proposals for select using (public.is_admin());
drop policy if exists sales_tasks_select on public.sales_tasks;
create policy sales_tasks_select on public.sales_tasks for select using (public.is_admin());

-- Upserts today's global briefing, replaces every pending proposal (of any day, so an old briefing never keeps
-- actionable proposals) and marks the run SUCCEEDED in the same transaction. Already decided proposals
-- (EXECUTED / DISMISSED) are kept. Only proposals with an in-app url ("/x", not "//host" or "/\host") are
-- stored. Returns briefing_date.
create or replace function public.save_ai_daily_sales_briefing(p_run_id uuid, p_briefing jsonb)
returns date
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_date date := public.sales_today();
  v_briefing_id uuid;
begin
  if not (public.is_admin() or public.is_service_role()) then
    raise exception 'Solo un administrador puede generar el briefing' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.ai_agent_runs where id = p_run_id and status = 'RUNNING' for update) then
    raise exception 'La ejecución no está en curso' using errcode = 'P0001';
  end if;

  insert into public.ai_daily_sales_briefings (
    briefing_date, user_id, headline, summary, metrics, priorities, opportunities, wins, risks, changes,
    raw_context, model, run_id, generated_by, generated_at
  )
  values (
    v_date, null, p_briefing ->> 'headline', p_briefing ->> 'summary', p_briefing -> 'metrics',
    p_briefing -> 'priorities', p_briefing -> 'opportunities', p_briefing -> 'wins', p_briefing -> 'risks',
    coalesce(p_briefing -> 'changes', '[]'::jsonb),
    p_briefing -> 'raw_context', p_briefing ->> 'model', p_run_id, auth.uid(), now()
  )
  on conflict (briefing_date, user_id) do update
     set headline = excluded.headline, summary = excluded.summary, metrics = excluded.metrics,
         priorities = excluded.priorities, opportunities = excluded.opportunities, wins = excluded.wins,
         risks = excluded.risks, changes = excluded.changes, raw_context = excluded.raw_context,
         model = excluded.model, run_id = excluded.run_id, generated_by = excluded.generated_by,
         generated_at = excluded.generated_at, updated_at = now()
  returning id into v_briefing_id;

  update public.ai_action_proposals
     set status = 'SUPERSEDED'
   where status = 'PROPOSED';

  insert into public.ai_action_proposals (
    briefing_id, run_id, type, title, reason, payload, entity_type, entity_id, url
  )
  select v_briefing_id, p_run_id, a ->> 'type', a ->> 'title', a ->> 'reason', coalesce(a -> 'payload', '{}'::jsonb),
         a ->> 'entity_type', a ->> 'entity_id', a ->> 'url'
    from jsonb_array_elements(coalesce(p_briefing -> 'proposed_actions', '[]'::jsonb)) a
   where left(a ->> 'url', 1) = '/' and left(a ->> 'url', 2) not in ('//', '/\');

  perform public.finish_ai_agent_run(
    p_run_id, 'SUCCEEDED', p_briefing ->> 'model', (p_briefing ->> 'input_tokens')::int,
    (p_briefing ->> 'output_tokens')::int, null, p_briefing -> 'metadata'
  );

  return v_date;
end;
$$;

-- Locks a proposal for a decision. Raises unless it exists and is still PROPOSED.
create or replace function public.lock_proposed_ai_action(p_proposal_id uuid)
returns public.ai_action_proposals
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_proposal public.ai_action_proposals;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede gestionar las acciones' using errcode = 'P0001';
  end if;
  select * into v_proposal from public.ai_action_proposals where id = p_proposal_id for update;
  if not found then
    raise exception 'La acción no existe' using errcode = 'P0001';
  end if;
  if v_proposal.status <> 'PROPOSED' then
    raise exception 'Esta acción ya se ha decidido' using errcode = 'P0001';
  end if;
  return v_proposal;
end;
$$;

-- Raises unless the email subject and body are non-empty and within their limits.
create or replace function public.check_ai_email_text(p_subject text, p_body text)
returns void
language plpgsql
immutable
set search_path = public
as $$
begin
  if coalesce(char_length(btrim(p_subject)), 0) not between 1 and 200 then
    raise exception 'El asunto debe tener entre 1 y 200 caracteres' using errcode = 'P0001';
  end if;
  if coalesce(char_length(btrim(p_body)), 0) not between 1 and 5000 then
    raise exception 'El cuerpo debe tener entre 1 y 5000 caracteres' using errcode = 'P0001';
  end if;
end;
$$;

-- Stores the email draft prepared on demand for a PROPOSED CUSTOMER_EMAIL in payload.draft.
create or replace function public.save_ai_action_draft(p_proposal_id uuid, p_draft jsonb)
returns void
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_proposal public.ai_action_proposals := public.lock_proposed_ai_action(p_proposal_id);
begin
  if v_proposal.type <> 'CUSTOMER_EMAIL' then
    raise exception 'Solo los correos admiten borrador' using errcode = 'P0001';
  end if;
  perform public.check_ai_email_text(p_draft ->> 'subject', p_draft ->> 'body');

  update public.ai_action_proposals
     set payload = payload || jsonb_build_object(
           'draft', jsonb_build_object('subject', p_draft ->> 'subject', 'body', p_draft ->> 'body'))
   where id = p_proposal_id;
end;
$$;

-- Executes a PROPOSED action with the admin's (possibly edited) input and returns its result:
--   FOLLOWUP_TASK    { title, notes?, due_date } -> sales_tasks row          -> { task_id }
--   OPPORTUNITY_NOTE { note_text }               -> dated line in the notes  -> { opportunity_id }
--   CUSTOMER_EMAIL   { subject, body }           -> stored, nothing is sent  -> { subject, body }
create or replace function public.approve_ai_action(p_proposal_id uuid, p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_proposal public.ai_action_proposals := public.lock_proposed_ai_action(p_proposal_id);
  v_title text := btrim(p_input ->> 'title');
  v_notes text := nullif(btrim(p_input ->> 'notes'), '');
  v_due_date date;
  v_note_text text := btrim(p_input ->> 'note_text');
  v_opportunity_id uuid;
  v_author text;
  v_result jsonb;
begin
  if v_proposal.type = 'FOLLOWUP_TASK' then
    if coalesce(char_length(v_title), 0) not between 1 and 140 then
      raise exception 'El título debe tener entre 1 y 140 caracteres' using errcode = 'P0001';
    end if;
    if char_length(v_notes) > 1000 then
      raise exception 'Las notas no pueden superar 1000 caracteres' using errcode = 'P0001';
    end if;
    v_due_date := (p_input ->> 'due_date')::date;
    if v_due_date is null then
      raise exception 'La fecha de la tarea es obligatoria' using errcode = 'P0001';
    end if;
    if v_due_date < public.sales_today() then
      raise exception 'La fecha de la tarea no puede ser anterior a hoy' using errcode = 'P0001';
    end if;

    insert into public.sales_tasks (
      title, notes, due_date, entity_type, entity_id, url, source, proposal_id, created_by
    )
    values (
      v_title, v_notes, v_due_date, v_proposal.entity_type, v_proposal.entity_id, v_proposal.url, 'AI',
      v_proposal.id, auth.uid()
    )
    returning jsonb_build_object('task_id', id) into v_result;

  elsif v_proposal.type = 'OPPORTUNITY_NOTE' then
    if coalesce(char_length(v_note_text), 0) not between 1 and 1000 then
      raise exception 'La nota debe tener entre 1 y 1000 caracteres' using errcode = 'P0001';
    end if;
    -- Both opportunity ref shapes resolve to entity_type 'opportunity' (lib/ai/context.ts):
    --   opportunity:<id>              entity_id = opportunity id, url = /opportunities or /requests/<its request id>
    --   opportunity-request:<req id>  entity_id = request id,     url = /requests/<entity_id>
    -- So entity_id is a request id exactly when the url is /requests/<entity_id>; otherwise it is the opportunity id.
    select o.id into v_opportunity_id
      from public.opportunities o
     where case when v_proposal.url = '/requests/' || v_proposal.entity_id
                then o.request_id::text = v_proposal.entity_id
                else o.id::text = v_proposal.entity_id end
       for update;
    if v_opportunity_id is null then
      raise exception 'La oportunidad ya no existe' using errcode = 'P0001';
    end if;

    select coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), nullif(btrim(p.email), '')) into v_author
      from public.profiles p where p.id = auth.uid();

    update public.opportunities
       set notes = concat_ws(E'\n', nullif(notes, ''),
                             '[' || to_char(public.sales_today(), 'DD/MM/YYYY') || ' · ' || coalesce(v_author, 'Administrador') || '] ' || v_note_text)
     where id = v_opportunity_id;
    v_result := jsonb_build_object('opportunity_id', v_opportunity_id);

  else
    perform public.check_ai_email_text(p_input ->> 'subject', p_input ->> 'body');
    v_result := jsonb_build_object('subject', p_input ->> 'subject', 'body', p_input ->> 'body');
  end if;

  update public.ai_action_proposals
     set status = 'EXECUTED', decided_by = auth.uid(), decided_at = now(), result = v_result
   where id = p_proposal_id;

  return v_result;
end;
$$;

-- Dismisses a PROPOSED action; the optional reason (up to 400 characters) is kept in result.
create or replace function public.dismiss_ai_action(p_proposal_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
begin
  perform public.lock_proposed_ai_action(p_proposal_id);
  if char_length(btrim(p_reason)) > 400 then
    raise exception 'El motivo no puede superar 400 caracteres' using errcode = 'P0001';
  end if;

  update public.ai_action_proposals
     set status = 'DISMISSED', decided_by = auth.uid(), decided_at = now(),
         result = jsonb_build_object('reason', nullif(btrim(p_reason), ''))
   where id = p_proposal_id;
end;
$$;

-- Marks an OPEN task DONE; a task that is already done is left as it is.
create or replace function public.complete_sales_task(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede gestionar las acciones' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.sales_tasks where id = p_task_id) then
    raise exception 'La tarea no existe' using errcode = 'P0001';
  end if;

  update public.sales_tasks
     set status = 'DONE', completed_at = now(), completed_by = auth.uid()
   where id = p_task_id and status = 'OPEN';
end;
$$;

revoke execute on function public.save_ai_daily_sales_briefing(uuid, jsonb) from public, anon;
revoke execute on function public.lock_proposed_ai_action(uuid) from public, anon, authenticated;
revoke execute on function public.check_ai_email_text(text, text) from public, anon, authenticated;
revoke execute on function public.save_ai_action_draft(uuid, jsonb) from public, anon;
revoke execute on function public.approve_ai_action(uuid, jsonb) from public, anon;
revoke execute on function public.dismiss_ai_action(uuid, text) from public, anon;
revoke execute on function public.complete_sales_task(uuid) from public, anon;
grant execute on function public.save_ai_daily_sales_briefing(uuid, jsonb) to authenticated, service_role;
grant execute on function public.save_ai_action_draft(uuid, jsonb) to authenticated;
grant execute on function public.approve_ai_action(uuid, jsonb) to authenticated;
grant execute on function public.dismiss_ai_action(uuid, text) to authenticated;
grant execute on function public.complete_sales_task(uuid) to authenticated;

notify pgrst, 'reload schema';
