-- =====================================================================
-- 0011 - AI daily sales agent
-- Run log (ai_agent_runs) and one briefing per day (ai_daily_sales_briefings), both readable by admins only.
-- Writes go through security definer RPCs; the server never needs the service role.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- =====================================================================

create table if not exists public.ai_agent_runs (
  id uuid primary key default gen_random_uuid(),
  agent_name text not null,
  triggered_by uuid references public.profiles(id),
  status text not null check (status in ('RUNNING', 'SUCCEEDED', 'FAILED')),
  model text,
  input_tokens int,
  output_tokens int,
  duration_ms int,
  error text,
  metadata jsonb not null default '{}',
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

-- One RUNNING run per agent: a concurrent start hits this index.
create unique index if not exists ai_agent_runs_one_running_key on public.ai_agent_runs (agent_name) where status = 'RUNNING';

create table if not exists public.ai_daily_sales_briefings (
  id uuid primary key default gen_random_uuid(),
  briefing_date date not null,
  user_id uuid references public.profiles(id), -- null = global briefing; reserved for per-seller briefings
  headline text not null,
  summary text not null,
  metrics jsonb,
  priorities jsonb,
  opportunities jsonb,
  wins jsonb,
  risks jsonb,
  raw_context jsonb,
  model text,
  run_id uuid references public.ai_agent_runs(id),
  generated_by uuid references public.profiles(id),
  generated_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists ai_daily_sales_briefings_date_user_key
  on public.ai_daily_sales_briefings (briefing_date, user_id) nulls not distinct;

alter table public.ai_agent_runs enable row level security;
alter table public.ai_daily_sales_briefings enable row level security;

drop policy if exists ai_agent_runs_select on public.ai_agent_runs;
create policy ai_agent_runs_select on public.ai_agent_runs for select using (public.is_admin());
drop policy if exists ai_daily_sales_briefings_select on public.ai_daily_sales_briefings;
create policy ai_daily_sales_briefings_select on public.ai_daily_sales_briefings for select using (public.is_admin());

-- Starts a run. Runs RUNNING for over 5 minutes are closed as STALE first; a live one blocks the start.
create or replace function public.start_ai_agent_run(p_agent text)
returns uuid
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_run_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede generar el briefing' using errcode = 'P0001';
  end if;

  update public.ai_agent_runs
     set status = 'FAILED', error = 'STALE', finished_at = now()
   where agent_name = p_agent and status = 'RUNNING' and started_at < now() - interval '5 minutes';

  begin
    insert into public.ai_agent_runs (agent_name, triggered_by, status)
    values (p_agent, auth.uid(), 'RUNNING')
    returning id into v_run_id;
  exception when unique_violation then
    raise exception 'Ya se está generando un briefing' using errcode = 'P0001';
  end;

  return v_run_id;
end;
$$;

-- Closes a RUNNING run (used for failures; a success is closed by save_ai_daily_sales_briefing).
create or replace function public.finish_ai_agent_run(
  p_run_id uuid,
  p_status text,
  p_model text,
  p_input_tokens int,
  p_output_tokens int,
  p_error text,
  p_metadata jsonb
)
returns void
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede generar el briefing' using errcode = 'P0001';
  end if;
  if p_status not in ('SUCCEEDED', 'FAILED') then
    raise exception 'Estado de ejecución no válido' using errcode = 'P0001';
  end if;

  update public.ai_agent_runs
     set status = p_status, model = p_model, input_tokens = p_input_tokens, output_tokens = p_output_tokens,
         error = p_error, metadata = coalesce(p_metadata, '{}'::jsonb), finished_at = now(),
         duration_ms = (extract(epoch from now() - started_at) * 1000)::int
   where id = p_run_id and status = 'RUNNING';
  if not found then
    raise exception 'La ejecución no está en curso' using errcode = 'P0001';
  end if;
end;
$$;

-- Upserts today's global briefing and marks the run SUCCEEDED in the same transaction. Returns briefing_date.
create or replace function public.save_ai_daily_sales_briefing(p_run_id uuid, p_briefing jsonb)
returns date
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_date date := public.sales_today();
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede generar el briefing' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.ai_agent_runs where id = p_run_id and status = 'RUNNING' for update) then
    raise exception 'La ejecución no está en curso' using errcode = 'P0001';
  end if;

  insert into public.ai_daily_sales_briefings (
    briefing_date, user_id, headline, summary, metrics, priorities, opportunities, wins, risks,
    raw_context, model, run_id, generated_by, generated_at
  )
  values (
    v_date, null, p_briefing ->> 'headline', p_briefing ->> 'summary', p_briefing -> 'metrics',
    p_briefing -> 'priorities', p_briefing -> 'opportunities', p_briefing -> 'wins', p_briefing -> 'risks',
    p_briefing -> 'raw_context', p_briefing ->> 'model', p_run_id, auth.uid(), now()
  )
  on conflict (briefing_date, user_id) do update
     set headline = excluded.headline, summary = excluded.summary, metrics = excluded.metrics,
         priorities = excluded.priorities, opportunities = excluded.opportunities, wins = excluded.wins,
         risks = excluded.risks, raw_context = excluded.raw_context, model = excluded.model,
         run_id = excluded.run_id, generated_by = excluded.generated_by, generated_at = excluded.generated_at,
         updated_at = now();

  perform public.finish_ai_agent_run(
    p_run_id, 'SUCCEEDED', p_briefing ->> 'model', (p_briefing ->> 'input_tokens')::int,
    (p_briefing ->> 'output_tokens')::int, null, p_briefing -> 'metadata'
  );

  return v_date;
end;
$$;

revoke execute on function public.start_ai_agent_run(text) from public, anon;
revoke execute on function public.finish_ai_agent_run(uuid, text, text, int, int, text, jsonb) from public, anon;
revoke execute on function public.save_ai_daily_sales_briefing(uuid, jsonb) from public, anon;
grant execute on function public.start_ai_agent_run(text) to authenticated;
grant execute on function public.finish_ai_agent_run(uuid, text, text, int, int, text, jsonb) to authenticated;
grant execute on function public.save_ai_daily_sales_briefing(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';
