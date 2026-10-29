-- =====================================================================
-- 0013 - Briefing memory: changes since the previous briefing
-- Adds ai_daily_sales_briefings.changes (computed in code from the last briefings) and makes
-- save_ai_daily_sales_briefing store it. Admins and the service role only, as in 0012.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- =====================================================================

alter table public.ai_daily_sales_briefings add column if not exists changes jsonb not null default '[]';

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
         generated_at = excluded.generated_at, updated_at = now();

  perform public.finish_ai_agent_run(
    p_run_id, 'SUCCEEDED', p_briefing ->> 'model', (p_briefing ->> 'input_tokens')::int,
    (p_briefing ->> 'output_tokens')::int, null, p_briefing -> 'metadata'
  );

  return v_date;
end;
$$;

revoke execute on function public.save_ai_daily_sales_briefing(uuid, jsonb) from public, anon;
grant execute on function public.save_ai_daily_sales_briefing(uuid, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
