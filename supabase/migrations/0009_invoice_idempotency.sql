-- =====================================================================
-- 0009 - Idempotent invoice creation from orders
-- A client request_id makes a retried or double-clicked "Emitir factura" return the invoice it created.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- If 0008 is ever re-run, re-run this file afterwards (0008 recreates the 5-argument overload).
-- =====================================================================

alter table public.invoices add column if not exists request_id uuid; -- client idempotency key
create unique index if not exists invoices_request_id_key on public.invoices (request_id) where request_id is not null;

-- Replaces the 0008 signature: an extra trailing parameter would otherwise leave two ambiguous overloads.
drop function if exists public.create_invoice_from_order(uuid, jsonb, date, date, text);

-- p_lines: [{order_line_id, quantity}] (quantity 0 skips the line); null invoices everything still pending.
-- p_request_id makes retries idempotent: a repeated key returns the invoice it created on the same order.
create or replace function public.create_invoice_from_order(
  p_order_id uuid,
  p_lines jsonb,
  p_issue_date date default public.sales_today(),
  p_due_date date default null,
  p_notes text default null,
  p_request_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_order public.sales_orders%rowtype;
  v_issue_date date := coalesce(p_issue_date, public.sales_today());
  v_due_date date;
  v_request jsonb;
  v_negative boolean;
  v_invoice_id uuid;
  v_request_order_id uuid;
begin
  if not public.can_manage_invoices() then
    raise exception 'No tienes permiso para gestionar facturas' using errcode = 'P0001';
  end if;

  select * into v_order from public.sales_orders where id = p_order_id for update;
  if not found then
    raise exception 'Pedido no encontrado' using errcode = 'P0001';
  end if;
  -- Checked before the invoicing rules: the retry of an invoice that settled the order must still succeed.
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('create_invoice_from_order:' || p_request_id::text, 0));
    select id, order_id into v_invoice_id, v_request_order_id from public.invoices where request_id = p_request_id;
    if found then
      if v_request_order_id <> p_order_id then
        raise exception 'La solicitud ya se usó para otro documento' using errcode = 'P0001';
      end if;
      return v_invoice_id;
    end if;
  end if;
  if v_order.status = 'CANCELLED' then
    raise exception 'No se puede facturar un pedido cancelado' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.sales_order_lines where order_id = p_order_id and quantity_invoiced < quantity
  ) then
    raise exception 'El pedido ya está totalmente facturado' using errcode = 'P0001';
  end if;

  v_due_date := coalesce(p_due_date, v_issue_date + (select invoice_due_days from public.company_settings));
  if v_due_date < v_issue_date then
    raise exception 'El vencimiento no puede ser anterior a la emisión' using errcode = 'P0001';
  end if;

  -- Requested quantity per order line (repeated ids are added up, zero quantities dropped).
  if p_lines is null then
    select jsonb_agg(jsonb_build_object('order_line_id', id, 'quantity', quantity - quantity_invoiced))
      into v_request
      from public.sales_order_lines
     where order_id = p_order_id and quantity_invoiced < quantity;
  else
    if jsonb_typeof(p_lines) <> 'array' then
      raise exception 'Las líneas de la factura no son válidas' using errcode = 'P0001';
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('order_line_id', r.order_line_id, 'quantity', r.quantity))
                      filter (where r.quantity > 0), '[]'::jsonb),
           coalesce(bool_or(r.quantity < 0), false)
      into v_request, v_negative
      from (select (l ->> 'order_line_id')::uuid as order_line_id,
                   sum(coalesce((l ->> 'quantity')::numeric, 0)) as quantity
              from jsonb_array_elements(p_lines) l
             group by 1) r;

    if v_negative then
      raise exception 'La cantidad a facturar no puede ser negativa' using errcode = 'P0001';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_request) as r(order_line_id uuid, quantity numeric)
      where r.quantity <> round(r.quantity, 3)
    ) then
      raise exception 'La cantidad no puede tener más de tres decimales' using errcode = 'P0001';
    end if;
    if jsonb_array_length(v_request) = 0 then
      raise exception 'Indica al menos una línea a facturar' using errcode = 'P0001';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_request) as r(order_line_id uuid, quantity numeric)
      left join public.sales_order_lines l on l.id = r.order_line_id and l.order_id = p_order_id
      where l.id is null
    ) then
      raise exception 'La línea no pertenece al pedido' using errcode = 'P0001';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_request) as r(order_line_id uuid, quantity numeric)
      join public.sales_order_lines l on l.id = r.order_line_id
      where r.quantity > l.quantity - l.quantity_invoiced
    ) then
      raise exception 'La cantidad a facturar supera la pendiente' using errcode = 'P0001';
    end if;
  end if;

  insert into public.invoices (
    number, contact_id, company_id, customer_name, customer_tax_id, customer_email, customer_phone,
    customer_address, salesperson_id, currency, notes, created_by, order_id, issue_date, due_date, request_id
  )
  values (
    public.next_document_number('invoice'), v_order.contact_id, v_order.company_id, v_order.customer_name,
    v_order.customer_tax_id, v_order.customer_email, v_order.customer_phone, v_order.customer_address,
    v_order.salesperson_id, v_order.currency, nullif(btrim(p_notes), ''), auth.uid(), p_order_id,
    v_issue_date, v_due_date, p_request_id
  )
  returning id into v_invoice_id;

  insert into public.invoice_lines (
    invoice_id, position, product_id, description, quantity, unit_price, discount_percent, tax_rate, order_line_id
  )
  select v_invoice_id, l.position, l.product_id, l.description, r.quantity, l.unit_price,
         l.discount_percent, l.tax_rate, l.id
    from jsonb_to_recordset(v_request) as r(order_line_id uuid, quantity numeric)
    join public.sales_order_lines l on l.id = r.order_line_id;

  update public.sales_order_lines l
     set quantity_invoiced = l.quantity_invoiced + r.quantity
    from jsonb_to_recordset(v_request) as r(order_line_id uuid, quantity numeric)
   where l.id = r.order_line_id;

  perform public.sales_refresh_order_status(p_order_id);

  -- Nothing to collect: a zero-total invoice is settled from the start.
  update public.invoices set status = 'PAID' where id = v_invoice_id and total = 0;

  return v_invoice_id;
end;
$$;

revoke execute on function public.create_invoice_from_order(uuid, jsonb, date, date, text, uuid) from public, anon;
grant execute on function public.create_invoice_from_order(uuid, jsonb, date, date, text, uuid) to authenticated;

notify pgrst, 'reload schema';
