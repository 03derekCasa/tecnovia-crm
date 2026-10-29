-- =====================================================================
-- 0012 - Service role access for the daily sales agent cron
-- The scheduled job has no user session: it runs with the service role. sales_report and the three AI RPCs
-- of 0011 also accept it (it sees every document; triggered_by / generated_by stay null).
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- =====================================================================

create or replace function public.is_service_role()
returns boolean
language sql
stable
set search_path = public
as $$ select coalesce(auth.role() = 'service_role', false) $$;

-- Reporting -----------------------------------------------------------
-- Invoice managers (and admins) see every document; other sellers only their own quotes and
-- orders, and every invoice-based figure is 0 or empty for them. The service role sees everything.
-- conversion_rate is a percentage: quotes accepted / quotes sent in the last 12 months.
create or replace function public.sales_report(p_months int default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_uid uuid := auth.uid();
  v_all boolean := public.can_manage_invoices() or public.is_service_role();
  v_admin boolean := public.is_admin() or public.is_service_role();
  v_today date := public.sales_today();
  v_month date := date_trunc('month', public.sales_today())::date;
  v_months int := least(greatest(coalesce(p_months, 12), 1), 36);
  v_from date;
  v_result jsonb;
begin
  if not (public.can_sell() or public.is_service_role()) then
    raise exception 'No tienes permiso para vender' using errcode = 'P0001';
  end if;
  v_from := (v_month - make_interval(months => v_months - 1))::date;

  with quotes as (
    select * from public.sales_quotes q
     where v_all or v_uid in (q.salesperson_id, q.created_by)
  ),
  open_quotes as (
    select * from quotes where status = 'DRAFT' or (status = 'SENT' and valid_until >= v_today)
  ),
  orders_to_invoice as (
    select o.id,
           (select coalesce(sum(round(l.line_total * (l.quantity - l.quantity_invoiced) / l.quantity, 2)), 0)
              from public.sales_order_lines l where l.order_id = o.id) as pending_value
      from public.sales_orders o
     where (v_all or v_uid in (o.salesperson_id, o.created_by))
       and o.status not in ('CANCELLED', 'INVOICED')
  ),
  live_invoices as (
    select * from public.invoices i where v_all and i.status <> 'CANCELLED'
  ),
  period as (
    select * from live_invoices
     where issue_date >= v_from and issue_date < (v_month + interval '1 month')::date
  ),
  receivable as (
    select * from live_invoices where amount_due > 0
  ),
  conversion as (
    select count(*) as sent, count(*) filter (where accepted_at is not null) as accepted
      from quotes where sent_at >= now() - interval '12 months'
  )
  select jsonb_build_object(
    'kpis', jsonb_build_object(
      'invoiced_this_month', (select coalesce(sum(total), 0) from live_invoices
                               where issue_date >= v_month and issue_date <= v_today),
      'open_quotes_count', (select count(*) from open_quotes),
      'open_quotes_value', (select coalesce(sum(total), 0) from open_quotes),
      'orders_to_invoice_count', (select count(*) from orders_to_invoice),
      'orders_to_invoice_value', (select coalesce(sum(pending_value), 0) from orders_to_invoice),
      'receivable_count', (select count(*) from receivable),
      'receivable_value', (select coalesce(sum(amount_due), 0) from receivable),
      'overdue_count', (select count(*) from receivable where due_date < v_today),
      'overdue_value', (select coalesce(sum(amount_due), 0) from receivable where due_date < v_today),
      'average_ticket', (select coalesce(round(avg(total), 2), 0) from live_invoices
                          where issue_date > (v_today - interval '12 months')::date and issue_date <= v_today),
      'conversion_rate', (select case when sent = 0 then 0 else round(accepted * 100.0 / sent, 2) end
                            from conversion),
      'pipeline_value', (select coalesce(sum(value), 0) from public.opportunities
                          where stage not in ('WON', 'LOST') and (v_admin or owner_id = v_uid))
    ),
    'monthly', (
      select jsonb_agg(jsonb_build_object(
               'month', to_char(m, 'YYYY-MM'),
               'invoiced', (select coalesce(sum(total), 0) from period
                             where issue_date >= m and issue_date < m + interval '1 month')
             ) order by m)
        from generate_series(v_from, v_month, interval '1 month') m
    ),
    'by_salesperson', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'invoiced', s.invoiced)
                                order by s.invoiced desc), '[]'::jsonb)
        from (select i.salesperson_id as id,
                     coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email, 'Sin comercial') as name,
                     sum(i.total) as invoiced
                from period i
                left join public.profiles p on p.id = i.salesperson_id
               group by i.salesperson_id, p.first_name, p.last_name, p.email) s
    ),
    'by_customer', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'contact_id', c.contact_id, 'company_id', c.company_id, 'name', c.name, 'invoiced', c.invoiced
             ) order by c.invoiced desc), '[]'::jsonb)
        from (select contact_id, company_id,
                     (array_agg(customer_name order by issue_date desc, created_at desc))[1] as name,
                     sum(total) as invoiced
                from period
               group by contact_id, company_id,
                        case when contact_id is null and company_id is null then customer_name end
               order by invoiced desc
               limit 10) c
    ),
    'top_products', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'product_id', x.product_id, 'description', x.description, 'quantity', x.quantity, 'revenue', x.revenue
             ) order by x.revenue desc, x.quantity desc), '[]'::jsonb)
        from (select l.product_id, coalesce(pr.name, min(l.description)) as description,
                     sum(l.quantity) as quantity, sum(l.line_subtotal) as revenue
                from public.invoice_lines l
                join period i on i.id = l.invoice_id
                left join public.products pr on pr.id = l.product_id
               group by l.product_id, pr.name, case when l.product_id is null then l.description end
               order by revenue desc, quantity desc
               limit 10) x
    ),
    'collected_vs_pending', (
      select jsonb_build_object('collected', coalesce(sum(amount_paid), 0), 'pending', coalesce(sum(amount_due), 0))
        from period
    )
  )
  into v_result;

  return v_result;
end;
$$;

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
  if not (public.is_admin() or public.is_service_role()) then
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
  if not (public.is_admin() or public.is_service_role()) then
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
  if not (public.is_admin() or public.is_service_role()) then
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

revoke execute on function public.is_service_role() from public, anon;
revoke execute on function public.sales_report(int) from public, anon;
revoke execute on function public.start_ai_agent_run(text) from public, anon;
revoke execute on function public.finish_ai_agent_run(uuid, text, text, int, int, text, jsonb) from public, anon;
revoke execute on function public.save_ai_daily_sales_briefing(uuid, jsonb) from public, anon;
grant execute on function public.is_service_role() to authenticated, service_role;
grant execute on function public.sales_report(int) to authenticated, service_role;
grant execute on function public.start_ai_agent_run(text) to authenticated, service_role;
grant execute on function public.finish_ai_agent_run(uuid, text, text, int, int, text, jsonb) to authenticated, service_role;
grant execute on function public.save_ai_daily_sales_briefing(uuid, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
