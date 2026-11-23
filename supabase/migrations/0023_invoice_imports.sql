-- =====================================================================
-- 0023 - Invoice imports: invoices read from a PDF (AI extraction) and confirmed by a human
-- An invoice manager (can_manage_invoices) uploads a PDF, the server stores the AI extraction on an invoice_imports row
-- and, after review, confirm_invoice_import creates an ISSUED invoice with source 'IMPORT' and no order. Imported
-- numbers never consume the CRM sequence (next_document_number is untouched). Every write is a security definer RPC
-- (authenticated has only SELECT on invoice_imports). The PDF lives in the private bucket invoice-imports at
-- <importId>/source.pdf; no storage.objects policies, all storage access is server-side with the service role (as 0020).
-- cancel_invoice is re-created so invoices without an order skip the order bookkeeping; save_quote is re-created on
-- private helpers (line, customer and salesperson checks) shared with confirm_invoice_import.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- Spec: docs/superpowers/specs/2026-11-23-invoice-pdf-import-design.md
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Bucket
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('invoice-imports', 'invoice-imports', false, 10485760, array['application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------
-- 2) Tables
-- ---------------------------------------------------------------------

-- extraction is the validated AI output as received; it is never edited (the reviewed values go to the invoice).
create table if not exists public.invoice_imports (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'PENDING' check (status in ('PENDING', 'CONFIRMED', 'DISCARDED')),
  storage_path text not null,
  original_name text not null,
  size_bytes int not null check (size_bytes between 1 and 10485760),
  extraction jsonb,
  model text,
  input_tokens int,
  output_tokens int,
  error text,
  invoice_id uuid references public.invoices(id),
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz
);

create index if not exists invoice_imports_status_created_at_idx on public.invoice_imports (status, created_at);
create index if not exists invoice_imports_created_by_idx on public.invoice_imports (created_by);
create index if not exists invoice_imports_decided_by_idx on public.invoice_imports (decided_by);
create index if not exists invoice_imports_invoice_id_idx on public.invoice_imports (invoice_id);

-- Invoices either come from an order (every invoice before 0023) or from an import, never both.
alter table public.invoices
  add column if not exists source text not null default 'ORDER' check (source in ('ORDER', 'IMPORT')),
  add column if not exists import_id uuid references public.invoice_imports(id) on delete set null;
alter table public.invoices alter column order_id drop not null;
alter table public.invoices drop constraint if exists invoices_source_order_chk;
alter table public.invoices add constraint invoices_source_order_chk check (
  (source = 'ORDER' and order_id is not null) or (source = 'IMPORT' and order_id is null)
);

create unique index if not exists invoices_import_id_key on public.invoices (import_id) where import_id is not null;
-- Imported numbers are typed by people: "f-1 " and "F-1" are the same invoice. unique(number) stays.
create unique index if not exists invoices_number_normalized_key on public.invoices (lower(btrim(number)));

-- ---------------------------------------------------------------------
-- 3) RLS and grants
-- ---------------------------------------------------------------------

-- Invoice managers see their own imports; ADMIN sees all of them.
alter table public.invoice_imports enable row level security;
drop policy if exists "invoice_imports_select" on public.invoice_imports;
create policy "invoice_imports_select" on public.invoice_imports
  for select to authenticated using (public.can_manage_invoices() and (created_by = auth.uid() or public.is_admin()));

revoke all on public.invoice_imports from anon, authenticated;
grant select on public.invoice_imports to authenticated;

-- ---------------------------------------------------------------------
-- 4) Sales helpers shared by save_quote and confirm_invoice_import
-- ---------------------------------------------------------------------
-- Internal to the security definer RPCs (they run as the owner): not executable by API roles.

-- Line checks, so the user gets Spanish messages instead of constraint names. p_lines must already be an array (each
-- caller rejects anything else with its own message).
create or replace function private.sales_validate_lines(p_lines jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from jsonb_array_elements(p_lines) l where coalesce(btrim(l ->> 'description'), '') = '') then
    raise exception 'Cada línea necesita una descripción' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where coalesce((l ->> 'quantity')::numeric, 0) <= 0) then
    raise exception 'La cantidad de cada línea debe ser mayor que cero' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    where (l ->> 'quantity')::numeric <> round((l ->> 'quantity')::numeric, 3)
  ) then
    raise exception 'La cantidad no puede tener más de tres decimales' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where coalesce((l ->> 'unit_price')::numeric, -1) < 0) then
    raise exception 'El precio de cada línea no puede ser negativo' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    where coalesce((l ->> 'discount_percent')::numeric, 0) not between 0 and 100
       or coalesce((l ->> 'tax_rate')::numeric, -1) not between 0 and 100
  ) then
    raise exception 'El descuento y el IVA deben estar entre 0 y 100' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) l
    where nullif(l ->> 'product_id', '') is not null
      and not exists (select 1 from public.products p where p.id = (l ->> 'product_id')::uuid)
  ) then
    raise exception 'Producto no encontrado' using errcode = 'P0001';
  end if;
end;
$$;

-- Customer of a document: the linked contact (which brings its company) and company must exist, and the name is the
-- given one, else the company's, else the contact's. company_row.id is the resolved company. customer_address is the
-- billing address of the company (else the contact) as one line: street, postal code and city, country.
create or replace function private.sales_resolve_customer(
  p_contact_id uuid,
  p_company_id uuid,
  p_customer_name text,
  out contact_row public.contacts,
  out company_row public.companies,
  out customer_name text,
  out customer_address text
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_company_id uuid := p_company_id;
begin
  if p_contact_id is not null then
    select * into contact_row from public.contacts where id = p_contact_id;
    if not found then
      raise exception 'Contacto no encontrado' using errcode = 'P0001';
    end if;
    v_company_id := coalesce(v_company_id, contact_row.company_id);
  end if;
  if v_company_id is not null then
    select * into company_row from public.companies where id = v_company_id;
    if not found then
      raise exception 'Empresa no encontrada' using errcode = 'P0001';
    end if;
  end if;
  customer_name := coalesce(
    nullif(btrim(p_customer_name), ''),
    company_row.name,
    nullif(concat_ws(' ', contact_row.first_name, contact_row.last_name), '')
  );
  if customer_name is null then
    raise exception 'Indica un cliente' using errcode = 'P0001';
  end if;
  customer_address := nullif(concat_ws(', ',
    coalesce(company_row.address, contact_row.address),
    nullif(concat_ws(' ', coalesce(company_row.postal_code, contact_row.postal_code),
                          coalesce(company_row.city, contact_row.city)), ''),
    coalesce(company_row.country, contact_row.country)), '');
end;
$$;

-- Only an admin may assign a document to someone other than p_allowed_id; the salesperson must be able to sell.
create or replace function private.sales_check_salesperson(p_salesperson_id uuid, p_allowed_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not public.is_admin() and p_salesperson_id is distinct from p_allowed_id then
    raise exception 'Solo un administrador puede asignar otro comercial' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = p_salesperson_id and (role = 'ADMIN' or sales_enabled)
  ) then
    raise exception 'El comercial seleccionado no puede vender' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function
  private.sales_validate_lines(jsonb),
  private.sales_resolve_customer(uuid, uuid, text),
  private.sales_check_salesperson(uuid, uuid)
from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5) Import RPCs
-- ---------------------------------------------------------------------

-- Creates the PENDING import the server uploads the PDF to. PENDING imports older than 7 days (from any user) are
-- discarded here and their paths returned, so the caller deletes those files: cleanup without a cron.
create or replace function public.start_invoice_import(p_original_name text, p_size_bytes int)
returns table (import_id uuid, storage_path text, stale_paths text[])
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_id uuid := gen_random_uuid();
  v_stale text[];
begin
  if not public.can_manage_invoices() then
    raise exception 'No tienes permiso para gestionar facturas' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_original_name), '') = '' then
    raise exception 'Falta el nombre del archivo.' using errcode = 'P0001';
  end if;
  if p_size_bytes is null or p_size_bytes not between 1 and 10485760 then
    raise exception 'El PDF está vacío o supera los 10 MB.' using errcode = 'P0001';
  end if;

  with stale as (
    update public.invoice_imports i
       set status = 'DISCARDED', decided_at = now()
     where i.status = 'PENDING' and i.created_at < now() - interval '7 days'
    returning i.storage_path
  )
  select coalesce(array_agg(s.storage_path), '{}') into v_stale from stale s;

  insert into public.invoice_imports (id, storage_path, original_name, size_bytes, created_by)
  values (v_id, v_id::text || '/source.pdf', btrim(p_original_name), p_size_bytes, auth.uid());

  return query select v_id, v_id::text || '/source.pdf', v_stale;
end;
$$;

-- Stores the AI extraction (or the error that prevented it) on the caller's PENDING import.
create or replace function public.record_invoice_import_extraction(
  p_import_id uuid,
  p_extraction jsonb,
  p_model text,
  p_input_tokens int,
  p_output_tokens int,
  p_error text
)
returns void
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_import public.invoice_imports%rowtype;
begin
  if not public.can_manage_invoices() then
    raise exception 'No tienes permiso para gestionar facturas' using errcode = 'P0001';
  end if;

  select * into v_import from public.invoice_imports where id = p_import_id for update;
  if not found or not (v_import.created_by = auth.uid() or public.is_admin()) then
    raise exception 'Importación no encontrada.' using errcode = 'P0001';
  end if;
  if v_import.status <> 'PENDING' then
    raise exception 'Esta importación ya no está pendiente.' using errcode = 'P0001';
  end if;

  update public.invoice_imports
     set extraction = p_extraction, model = p_model, input_tokens = p_input_tokens,
         output_tokens = p_output_tokens, error = p_error
   where id = p_import_id;
end;
$$;

-- Discards a PENDING import and returns its storage path so the caller deletes the file.
create or replace function public.discard_invoice_import(p_import_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_import public.invoice_imports%rowtype;
begin
  if not public.can_manage_invoices() then
    raise exception 'No tienes permiso para gestionar facturas' using errcode = 'P0001';
  end if;

  select * into v_import from public.invoice_imports where id = p_import_id for update;
  if not found or not (v_import.created_by = auth.uid() or public.is_admin()) then
    raise exception 'Importación no encontrada.' using errcode = 'P0001';
  end if;
  if v_import.status <> 'PENDING' then
    raise exception 'Esta importación ya no está pendiente.' using errcode = 'P0001';
  end if;

  update public.invoice_imports
     set status = 'DISCARDED', decided_by = auth.uid(), decided_at = now()
   where id = p_import_id;

  return v_import.storage_path;
end;
$$;

-- Creates the reviewed invoice of a PENDING import. Idempotent: the import row lock serialises concurrent calls and a
-- CONFIRMED import returns its invoice. Totals come from the line triggers (sales_compute_line /
-- sales_recompute_document_totals); the currency is always the company currency.
-- p_invoice: {number, issue_date, due_date, contact_id, company_id, customer_name, customer_tax_id, customer_email,
--             customer_phone, customer_address, salesperson_id, notes}
-- p_lines:   [{description, quantity, unit_price, discount_percent, tax_rate}]
-- p_payment: {payment_date, method} or null; one payment for the whole total ("already paid").
create or replace function public.confirm_invoice_import(
  p_import_id uuid,
  p_invoice jsonb,
  p_lines jsonb,
  p_payment jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_uid uuid := auth.uid();
  v_admin boolean := public.is_admin();
  v_settings public.company_settings%rowtype;
  v_import public.invoice_imports%rowtype;
  v_number text := btrim(p_invoice ->> 'number');
  v_issue_date date := nullif(p_invoice ->> 'issue_date', '')::date;
  v_due_date date := nullif(p_invoice ->> 'due_date', '')::date;
  v_contact_id uuid := nullif(p_invoice ->> 'contact_id', '')::uuid;
  v_company_id uuid := nullif(p_invoice ->> 'company_id', '')::uuid;
  v_contact public.contacts%rowtype;
  v_company public.companies%rowtype;
  v_customer record;
  v_salesperson_id uuid := coalesce(nullif(p_invoice ->> 'salesperson_id', '')::uuid, auth.uid());
  v_lines jsonb := coalesce(p_lines, '[]'::jsonb);
  v_paid boolean := jsonb_typeof(p_payment) = 'object';
  v_payment_date date;
  v_payment_method public.payment_method;
  v_invoice_id uuid;
  v_total numeric;
  v_constraint text;
begin
  if not public.can_manage_invoices() then
    raise exception 'No tienes permiso para gestionar facturas' using errcode = 'P0001';
  end if;

  select * into v_import from public.invoice_imports where id = p_import_id for update;
  if not found or not (v_import.created_by = v_uid or v_admin) then
    raise exception 'Importación no encontrada.' using errcode = 'P0001';
  end if;
  if v_import.status = 'CONFIRMED' then
    return v_import.invoice_id;
  end if;
  if v_import.status <> 'PENDING' then
    raise exception 'Esta importación ya no está pendiente.' using errcode = 'P0001';
  end if;

  select * into v_settings from public.company_settings;

  -- Number: free text, unique ignoring case and surrounding spaces, and outside the CRM series
  -- (<invoice_prefix>-<YYYY>-<NNNN+>) so next_document_number('invoice') never collides with an import.
  if coalesce(v_number, '') = '' then
    raise exception 'Indica el número de la factura.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.invoices where lower(btrim(number)) = lower(v_number)) then
    raise exception 'Ya existe una factura con ese número.' using errcode = 'P0001';
  end if;
  if lower(left(v_number, length(v_settings.invoice_prefix) + 1)) = lower(v_settings.invoice_prefix || '-')
     and substr(v_number, length(v_settings.invoice_prefix) + 2) ~ '^\d{4}-\d{4,}$' then
    raise exception 'Ese número pertenece a la numeración del CRM.' using errcode = 'P0001';
  end if;

  if jsonb_typeof(v_lines) <> 'array' or jsonb_array_length(v_lines) = 0 then
    raise exception 'Añade al menos una línea.' using errcode = 'P0001';
  end if;
  perform private.sales_validate_lines(v_lines);

  if v_issue_date is null then
    raise exception 'Indica la fecha de emisión.' using errcode = 'P0001';
  end if;
  v_due_date := coalesce(v_due_date, v_issue_date + v_settings.invoice_due_days);
  if v_due_date < v_issue_date then
    raise exception 'El vencimiento no puede ser anterior a la emisión' using errcode = 'P0001';
  end if;

  perform private.sales_check_salesperson(v_salesperson_id, v_uid);

  -- Customer: the data printed on the invoice wins; the linked company/contact fills the gaps.
  select * into v_customer
    from private.sales_resolve_customer(v_contact_id, v_company_id, p_invoice ->> 'customer_name');
  v_contact := v_customer.contact_row;
  v_company := v_customer.company_row;
  v_company_id := v_company.id;

  if v_paid then
    v_payment_date := coalesce(nullif(p_payment ->> 'payment_date', '')::date, v_issue_date);
    v_payment_method := coalesce(nullif(p_payment ->> 'method', ''), 'TRANSFER')::public.payment_method;
    if v_payment_date < v_issue_date then
      raise exception 'La fecha de cobro no puede ser anterior a la emisión.' using errcode = 'P0001';
    end if;
    if v_payment_date > public.sales_today() then
      raise exception 'La fecha de cobro no puede ser posterior a hoy.' using errcode = 'P0001';
    end if;
  end if;

  begin
    insert into public.invoices (
      number, contact_id, company_id, customer_name, customer_tax_id, customer_email, customer_phone,
      customer_address, salesperson_id, currency, notes, created_by, issue_date, due_date, status, source, import_id
    )
    values (
      v_number, v_contact_id, v_company_id, v_customer.customer_name,
      coalesce(nullif(btrim(p_invoice ->> 'customer_tax_id'), ''), v_company.tax_id),
      coalesce(nullif(btrim(p_invoice ->> 'customer_email'), ''), v_contact.email, v_company.email),
      coalesce(nullif(btrim(p_invoice ->> 'customer_phone'), ''), v_contact.phone, v_company.phone),
      coalesce(nullif(btrim(p_invoice ->> 'customer_address'), ''), v_customer.customer_address),
      v_salesperson_id, v_settings.currency, nullif(btrim(p_invoice ->> 'notes'), ''), v_uid,
      v_issue_date, v_due_date, 'ISSUED', 'IMPORT', p_import_id
    )
    returning id into v_invoice_id;
  exception when unique_violation then
    -- A concurrent import took the same number between the check above and this insert; any other unique
    -- violation is not about the number and is raised as is.
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint in ('invoices_number_key', 'invoices_number_normalized_key') then
      raise exception 'Ya existe una factura con ese número.' using errcode = 'P0001';
    end if;
    raise;
  end;

  insert into public.invoice_lines (invoice_id, position, description, quantity, unit_price, discount_percent, tax_rate)
  select v_invoice_id, (l.ord - 1)::int, btrim(l.v ->> 'description'), (l.v ->> 'quantity')::numeric,
         (l.v ->> 'unit_price')::numeric, coalesce((l.v ->> 'discount_percent')::numeric, 0),
         (l.v ->> 'tax_rate')::numeric
    from jsonb_array_elements(v_lines) with ordinality as l(v, ord);

  select total into v_total from public.invoices where id = v_invoice_id;
  if v_total = 0 then
    -- Nothing to collect: a zero-total invoice is settled from the start (as create_invoice_from_order).
    update public.invoices set status = 'PAID' where id = v_invoice_id;
  elsif v_paid then
    -- payments_recompute_invoice sets amount_paid and the PAID status.
    insert into public.payments (invoice_id, amount, payment_date, payment_method, created_by)
    values (v_invoice_id, v_total, v_payment_date, v_payment_method, v_uid);
  end if;

  update public.invoice_imports
     set status = 'CONFIRMED', invoice_id = v_invoice_id, decided_by = v_uid, decided_at = now()
   where id = p_import_id;

  return v_invoice_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 6) cancel_invoice without an order; save_quote on the shared helpers
-- ---------------------------------------------------------------------

-- Same as 0008, but the order lock, the quantity give-back and the order status refresh run only for order invoices.
create or replace function public.cancel_invoice(p_invoice_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_invoice public.invoices%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede cancelar facturas' using errcode = 'P0001';
  end if;

  select * into v_invoice from public.invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'Factura no encontrada' using errcode = 'P0001';
  end if;
  if v_invoice.status = 'CANCELLED' then
    return;
  end if;
  if exists (select 1 from public.payments where invoice_id = p_invoice_id and voided_at is null) then
    raise exception 'La factura tiene pagos registrados; anúlalos antes de cancelarla' using errcode = 'P0001';
  end if;

  if v_invoice.order_id is not null then
    -- The order lock serialises with create_invoice_from_order on the same order.
    perform 1 from public.sales_orders where id = v_invoice.order_id for update;

    update public.sales_order_lines l
       set quantity_invoiced = l.quantity_invoiced - i.quantity
      from (select order_line_id, sum(quantity) as quantity
              from public.invoice_lines
             where invoice_id = p_invoice_id and order_line_id is not null
             group by order_line_id) i
     where l.id = i.order_line_id;
  end if;

  update public.invoices
     set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = nullif(btrim(p_reason), '')
   where id = p_invoice_id;

  if v_invoice.order_id is not null then
    perform public.sales_refresh_order_status(v_invoice.order_id);
  end if;
end;
$$;

-- Same behaviour and messages as 0008; the customer, salesperson and line checks now live in the private helpers
-- above (shared with confirm_invoice_import).
create or replace function public.save_quote(p_quote jsonb, p_lines jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := nullif(p_quote ->> 'id', '')::uuid;
  v_existing public.sales_quotes%rowtype;
  v_customer record;
  v_contact public.contacts%rowtype;
  v_company public.companies%rowtype;
  v_contact_id uuid := nullif(p_quote ->> 'contact_id', '')::uuid;
  v_company_id uuid := nullif(p_quote ->> 'company_id', '')::uuid;
  v_opportunity_id uuid := nullif(p_quote ->> 'opportunity_id', '')::uuid;
  v_salesperson_id uuid;
  v_quote_date date;
  v_valid_until date;
  v_lines jsonb := coalesce(p_lines, '[]'::jsonb);
  v_request_id uuid := nullif(p_quote ->> 'request_id', '')::uuid;
  v_admin boolean := public.is_admin();
begin
  if not public.can_sell() then
    raise exception 'No tienes permiso para vender' using errcode = 'P0001';
  end if;

  -- Idempotent creation: a repeated request_id (double click, retry) returns the quote it created.
  -- The advisory lock serialises concurrent calls carrying the same key.
  if v_id is null and v_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('save_quote:' || v_request_id::text, 0));
    select * into v_existing from public.sales_quotes where request_id = v_request_id;
    if found then
      if v_existing.created_by is distinct from v_uid then
        raise exception 'La solicitud ya se usó para otro documento' using errcode = 'P0001';
      end if;
      return v_existing.id;
    end if;
  end if;

  if v_id is not null then
    select * into v_existing from public.sales_quotes where id = v_id for update;
    if not found or not public.sales_can_access(v_existing.salesperson_id, v_existing.created_by) then
      raise exception 'Presupuesto no encontrado' using errcode = 'P0001';
    end if;
    if v_existing.status <> 'DRAFT' then
      raise exception 'Solo se pueden editar presupuestos en borrador' using errcode = 'P0001';
    end if;
  end if;

  -- Customer snapshot: the company (billing data) wins over the contact; a contact brings its company.
  select * into v_customer
    from private.sales_resolve_customer(v_contact_id, v_company_id, p_quote ->> 'customer_name');
  v_contact := v_customer.contact_row;
  v_company := v_customer.company_row;
  v_company_id := v_company.id;

  -- Opportunities are admin-only: other users may link only their own (or keep the current link),
  -- and get the same message whether the opportunity exists or not.
  if v_opportunity_id is not null
     and v_opportunity_id is distinct from v_existing.opportunity_id
     and not exists (
       select 1 from public.opportunities
       where id = v_opportunity_id and (v_admin or owner_id = v_uid)
     ) then
    raise exception 'Oportunidad no encontrada' using errcode = 'P0001';
  end if;

  -- Only an admin may assign the quote to another salesperson; others keep the current one (or themselves).
  v_salesperson_id := coalesce(nullif(p_quote ->> 'salesperson_id', '')::uuid, v_existing.salesperson_id, v_uid);
  perform private.sales_check_salesperson(v_salesperson_id, coalesce(v_existing.salesperson_id, v_uid));

  v_quote_date := coalesce(nullif(p_quote ->> 'quote_date', '')::date, v_existing.quote_date, public.sales_today());
  v_valid_until := coalesce(
    nullif(p_quote ->> 'valid_until', '')::date,
    v_existing.valid_until,
    v_quote_date + (select quote_validity_days from public.company_settings)
  );
  if v_valid_until < v_quote_date then
    raise exception 'La validez no puede ser anterior a la fecha del presupuesto' using errcode = 'P0001';
  end if;

  if jsonb_typeof(v_lines) <> 'array' then
    raise exception 'Las líneas del presupuesto no son válidas' using errcode = 'P0001';
  end if;
  perform private.sales_validate_lines(v_lines);

  if v_id is null then
    insert into public.sales_quotes (
      number, contact_id, company_id, customer_name, customer_tax_id, customer_email, customer_phone,
      customer_address, salesperson_id, currency, notes, created_by, opportunity_id, quote_date, valid_until, terms,
      request_id
    )
    values (
      public.next_document_number('quote'), v_contact_id, v_company_id, v_customer.customer_name, v_company.tax_id,
      coalesce(v_contact.email, v_company.email), coalesce(v_contact.phone, v_company.phone), v_customer.customer_address,
      v_salesperson_id, (select currency from public.company_settings), p_quote ->> 'notes', v_uid,
      v_opportunity_id, v_quote_date, v_valid_until, p_quote ->> 'terms', v_request_id
    )
    returning id into v_id;
  else
    update public.sales_quotes
       set contact_id = v_contact_id,
           company_id = v_company_id,
           customer_name = v_customer.customer_name,
           customer_tax_id = v_company.tax_id,
           customer_email = coalesce(v_contact.email, v_company.email),
           customer_phone = coalesce(v_contact.phone, v_company.phone),
           customer_address = v_customer.customer_address,
           salesperson_id = v_salesperson_id,
           notes = p_quote ->> 'notes',
           opportunity_id = v_opportunity_id,
           quote_date = v_quote_date,
           valid_until = v_valid_until,
           terms = p_quote ->> 'terms'
     where id = v_id;
    delete from public.sales_quote_lines where quote_id = v_id;
  end if;

  insert into public.sales_quote_lines (
    quote_id, position, product_id, description, quantity, unit_price, discount_percent, tax_rate
  )
  select v_id, (l.ord - 1)::int, nullif(l.v ->> 'product_id', '')::uuid, btrim(l.v ->> 'description'),
         (l.v ->> 'quantity')::numeric, (l.v ->> 'unit_price')::numeric,
         coalesce((l.v ->> 'discount_percent')::numeric, 0), (l.v ->> 'tax_rate')::numeric
    from jsonb_array_elements(v_lines) with ordinality as l(v, ord);

  return v_id;
end;
$$;

revoke execute on function
  public.start_invoice_import(text, int),
  public.record_invoice_import_extraction(uuid, jsonb, text, int, int, text),
  public.discard_invoice_import(uuid),
  public.confirm_invoice_import(uuid, jsonb, jsonb, jsonb),
  public.cancel_invoice(uuid, text),
  public.save_quote(jsonb, jsonb)
from public, anon;
grant execute on function
  public.start_invoice_import(text, int),
  public.record_invoice_import_extraction(uuid, jsonb, text, int, int, text),
  public.discard_invoice_import(uuid),
  public.confirm_invoice_import(uuid, jsonb, jsonb, jsonb),
  public.cancel_invoice(uuid, text),
  public.save_quote(jsonb, jsonb)
to authenticated;

notify pgrst, 'reload schema';
