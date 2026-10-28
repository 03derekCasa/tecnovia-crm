-- =====================================================================
-- 0008 - Sales module (quotes, orders, invoices, payments, catalog)
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- Spec: docs/superpowers/specs/2026-10-28-sales-module-design.md
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Permissions, settings, numbering, catalog
-- ---------------------------------------------------------------------

-- Enums ---------------------------------------------------------------
do $$ begin
  create type quote_status as enum ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type sales_order_status as enum
    ('DRAFT', 'CONFIRMED', 'PROCESSING', 'READY', 'DELIVERED', 'PARTIALLY_INVOICED', 'INVOICED', 'CANCELLED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type invoice_status as enum ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED');
exception when duplicate_object then null; end $$;

do $$ begin
  create type payment_method as enum ('CASH', 'CARD', 'TRANSFER', 'OTHER');
exception when duplicate_object then null; end $$;

-- Permission flags on profiles (only ADMIN can change them: profiles_admin_update)
alter table public.profiles add column if not exists sales_enabled boolean not null default false;
alter table public.profiles add column if not exists can_view_costs boolean not null default false;
alter table public.profiles add column if not exists can_manage_invoices boolean not null default false;
alter table public.profiles add column if not exists can_manage_products boolean not null default false;

-- Business date in Spain (Supabase runs in UTC, so current_date would shift near midnight)
create or replace function public.sales_today()
returns date
language sql
stable
set search_path = public
set statement_timeout = '5s'
as $$ select (now() at time zone 'Europe/Madrid')::date $$;

-- Permission helpers --------------------------------------------------
create or replace function public.can_sell()
returns boolean
language sql
stable
security definer
set search_path = public
set statement_timeout = '5s'
as $$
  select exists(
    select 1 from public.profiles p
    where p.id = auth.uid() and (p.role = 'ADMIN' or p.sales_enabled)
  );
$$;

create or replace function public.can_view_costs()
returns boolean
language sql
stable
security definer
set search_path = public
set statement_timeout = '5s'
as $$
  select exists(
    select 1 from public.profiles p
    where p.id = auth.uid() and (p.role = 'ADMIN' or (p.sales_enabled and p.can_view_costs))
  );
$$;

create or replace function public.can_manage_invoices()
returns boolean
language sql
stable
security definer
set search_path = public
set statement_timeout = '5s'
as $$
  select exists(
    select 1 from public.profiles p
    where p.id = auth.uid() and (p.role = 'ADMIN' or (p.sales_enabled and p.can_manage_invoices))
  );
$$;

create or replace function public.can_manage_products()
returns boolean
language sql
stable
security definer
set search_path = public
set statement_timeout = '5s'
as $$
  select exists(
    select 1 from public.profiles p
    where p.id = auth.uid() and (p.role = 'ADMIN' or (p.sales_enabled and p.can_manage_products))
  );
$$;

revoke execute on function public.can_sell(), public.can_view_costs(),
  public.can_manage_invoices(), public.can_manage_products() from public, anon;
grant execute on function public.can_sell(), public.can_view_costs(),
  public.can_manage_invoices(), public.can_manage_products() to authenticated, service_role;

-- Company settings (single row) ---------------------------------------
create table if not exists public.company_settings (
  id boolean primary key default true check (id),
  trade_name text,
  legal_name text,
  tax_id text,
  address text,
  city text,
  postal_code text,
  country text,
  email text,
  phone text,
  logo_storage_path text,
  quote_validity_days int not null default 30 check (quote_validity_days > 0),
  invoice_due_days int not null default 30 check (invoice_due_days >= 0),
  default_tax_rate numeric(5,2) not null default 21 check (default_tax_rate between 0 and 100),
  currency text not null default 'EUR',
  quote_prefix text not null default 'Q',
  order_prefix text not null default 'SO',
  invoice_prefix text not null default 'INV',
  updated_at timestamptz not null default now()
);

insert into public.company_settings (id) values (true) on conflict (id) do nothing;

drop trigger if exists company_settings_set_updated_at on public.company_settings;
create trigger company_settings_set_updated_at
  before update on public.company_settings
  for each row execute procedure set_updated_at();

alter table public.company_settings enable row level security;
drop policy if exists "company_settings_select_sellers" on public.company_settings;
drop policy if exists "company_settings_admin_write" on public.company_settings;
drop policy if exists "company_settings_admin_insert" on public.company_settings;
drop policy if exists "company_settings_admin_update" on public.company_settings;
create policy "company_settings_select_sellers" on public.company_settings
  for select to authenticated using (public.can_sell());
-- No DELETE policy: the single settings row cannot be removed.
create policy "company_settings_admin_insert" on public.company_settings
  for insert to authenticated with check (public.is_admin());
create policy "company_settings_admin_update" on public.company_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Private bucket for the company logo (access is signed URLs generated server-side)
insert into storage.buckets (id, name, public)
values ('branding', 'branding', false)
on conflict (id) do nothing;

-- Document numbering --------------------------------------------------
create table if not exists public.document_sequences (
  series text not null check (series in ('quote', 'order', 'invoice')),
  year int not null,
  last_number int not null default 0,
  primary key (series, year)
);

-- No policies: only security definer functions (table owner) touch it.
alter table public.document_sequences enable row level security;

create or replace function public.next_document_number(p_series text)
returns text
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_year int := extract(year from public.sales_today())::int;
  v_prefix text;
  v_number int;
begin
  select case p_series
           when 'quote' then quote_prefix
           when 'order' then order_prefix
           when 'invoice' then invoice_prefix
         end
    into v_prefix
    from public.company_settings;

  if v_prefix is null then
    raise exception 'Serie de documentos desconocida: %', p_series using errcode = 'P0001';
  end if;

  insert into public.document_sequences as s (series, year, last_number)
  values (p_series, v_year, 1)
  on conflict (series, year) do update set last_number = s.last_number + 1
  returning s.last_number into v_number;

  return v_prefix || '-' || v_year || '-' ||
    case when v_number < 10000 then lpad(v_number::text, 4, '0') else v_number::text end;
end;
$$;

revoke execute on function public.next_document_number(text) from public, anon, authenticated, service_role;

-- Product catalog -----------------------------------------------------
create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  description text,
  created_at timestamptz not null default now()
);

create unique index if not exists product_categories_name_key on public.product_categories (lower(name));

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  description text,
  sku text,
  barcode text,
  category_id uuid references public.product_categories(id) on delete set null,
  sale_price numeric(12,2) not null check (sale_price >= 0),
  cost_price numeric(12,2) check (cost_price >= 0),
  tax_rate numeric(5,2) not null default 21 check (tax_rate between 0 and 100),
  stock_quantity numeric(12,3) not null default 0,
  minimum_stock numeric(12,3) not null default 0,
  track_stock boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists products_sku_key on public.products (lower(sku)) where sku is not null;
create unique index if not exists products_barcode_key on public.products (barcode) where barcode is not null;
create index if not exists products_name_idx on public.products (lower(name));
create index if not exists products_category_id_idx on public.products (category_id);

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
  before update on public.products
  for each row execute procedure set_updated_at();

alter table public.product_categories enable row level security;
alter table public.products enable row level security;

drop policy if exists "product_categories_select_sellers" on public.product_categories;
drop policy if exists "product_categories_manage" on public.product_categories;
create policy "product_categories_select_sellers" on public.product_categories
  for select to authenticated using (public.can_sell());
create policy "product_categories_manage" on public.product_categories
  for all to authenticated using (public.can_manage_products()) with check (public.can_manage_products());

-- No DELETE policy on products: they are deactivated, never removed.
drop policy if exists "products_select_costs_or_managers" on public.products;
drop policy if exists "products_insert_managers" on public.products;
drop policy if exists "products_update_managers" on public.products;
create policy "products_select_costs_or_managers" on public.products
  for select to authenticated using (public.can_view_costs() or public.can_manage_products());
create policy "products_insert_managers" on public.products
  for insert to authenticated with check (public.can_manage_products());
create policy "products_update_managers" on public.products
  for update to authenticated using (public.can_manage_products()) with check (public.can_manage_products());

-- Views run with owner rights (security_invoker = false) so the RLS of products/profiles
-- does not hide rows from sellers; visibility is decided by can_sell().
create or replace view public.products_catalog with (security_invoker = false) as
select id, name, description, sku, barcode, category_id, sale_price, tax_rate,
       stock_quantity, minimum_stock, track_stock, active, created_at, updated_at
from public.products
where public.can_sell();

-- Salespeople (names only) without widening access to profiles personal data.
create or replace view public.salespeople with (security_invoker = false) as
select id, first_name, last_name, email, role
from public.profiles
where (role = 'ADMIN' or sales_enabled) and public.can_sell();

revoke all on public.products_catalog, public.salespeople from public, anon;
grant select on public.products_catalog, public.salespeople to authenticated;

-- Sellers may look up and create customers (updates stay admin-only)
drop policy if exists "sales_select_contacts" on public.contacts;
drop policy if exists "sales_insert_contacts" on public.contacts;
drop policy if exists "sales_select_companies" on public.companies;
drop policy if exists "sales_insert_companies" on public.companies;
create policy "sales_select_contacts" on public.contacts
  for select to authenticated using (public.can_sell());
create policy "sales_insert_contacts" on public.contacts
  for insert to authenticated with check (public.can_sell());
create policy "sales_select_companies" on public.companies
  for select to authenticated using (public.can_sell());
create policy "sales_insert_companies" on public.companies
  for insert to authenticated with check (public.can_sell());

-- ---------------------------------------------------------------------
-- 2) Quotes, orders, invoices, payments
-- ---------------------------------------------------------------------

create table if not exists public.sales_quotes (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  contact_id uuid references public.contacts(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  customer_name text,
  customer_tax_id text,
  customer_email text,
  customer_phone text,
  customer_address text,
  salesperson_id uuid references public.profiles(id) on delete set null,
  currency text not null default 'EUR',
  subtotal numeric(12,2) not null default 0,
  discount_total numeric(12,2) not null default 0,
  tax_total numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id) on delete set null,
  cancel_reason text,
  constraint sales_quotes_customer_chk check (contact_id is not null or company_id is not null or customer_name is not null),
  opportunity_id uuid references public.opportunities(id) on delete set null,
  status quote_status not null default 'DRAFT',
  quote_date date not null default public.sales_today(),
  valid_until date not null,
  terms text,
  sent_at timestamptz,
  accepted_at timestamptz,
  rejected_at timestamptz,
  request_id uuid -- client idempotency key (double click / retry of "create quote")
);

create table if not exists public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  contact_id uuid references public.contacts(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  customer_name text,
  customer_tax_id text,
  customer_email text,
  customer_phone text,
  customer_address text,
  salesperson_id uuid references public.profiles(id) on delete set null,
  currency text not null default 'EUR',
  subtotal numeric(12,2) not null default 0,
  discount_total numeric(12,2) not null default 0,
  tax_total numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id) on delete set null,
  cancel_reason text,
  constraint sales_orders_customer_chk check (contact_id is not null or company_id is not null or customer_name is not null),
  quote_id uuid not null unique references public.sales_quotes(id) on delete restrict,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  status sales_order_status not null default 'CONFIRMED',
  order_date date not null default public.sales_today(),
  delivered_at timestamptz
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  contact_id uuid references public.contacts(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  customer_name text,
  customer_tax_id text,
  customer_email text,
  customer_phone text,
  customer_address text,
  salesperson_id uuid references public.profiles(id) on delete set null,
  currency text not null default 'EUR',
  subtotal numeric(12,2) not null default 0,
  discount_total numeric(12,2) not null default 0,
  tax_total numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id) on delete set null,
  cancel_reason text,
  constraint invoices_customer_chk check (contact_id is not null or company_id is not null or customer_name is not null),
  order_id uuid not null references public.sales_orders(id) on delete restrict,
  status invoice_status not null default 'ISSUED',
  issue_date date not null default public.sales_today(),
  due_date date not null,
  amount_paid numeric(12,2) not null default 0,
  amount_due numeric(12,2) generated always as (total - amount_paid) stored,
  invoice_type text not null default 'STANDARD' check (invoice_type in ('STANDARD', 'CREDIT_NOTE', 'DOWN_PAYMENT')),
  corrects_invoice_id uuid references public.invoices(id) on delete set null
);

create table if not exists public.sales_quote_lines (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.sales_quotes(id) on delete cascade,
  position int not null default 0,
  product_id uuid references public.products(id) on delete set null,
  description text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  tax_rate numeric(5,2) not null check (tax_rate between 0 and 100),
  line_subtotal numeric(12,2) not null default 0,
  line_discount numeric(12,2) not null default 0,
  line_tax numeric(12,2) not null default 0,
  line_total numeric(12,2) not null default 0
);

create index if not exists sales_quote_lines_quote_id_idx on public.sales_quote_lines (quote_id, position);
create index if not exists sales_quote_lines_product_id_idx on public.sales_quote_lines (product_id);

create table if not exists public.sales_order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.sales_orders(id) on delete cascade,
  position int not null default 0,
  product_id uuid references public.products(id) on delete set null,
  description text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  tax_rate numeric(5,2) not null check (tax_rate between 0 and 100),
  line_subtotal numeric(12,2) not null default 0,
  line_discount numeric(12,2) not null default 0,
  line_tax numeric(12,2) not null default 0,
  line_total numeric(12,2) not null default 0,
  quote_line_id uuid references public.sales_quote_lines(id) on delete set null,
  quantity_invoiced numeric(12,3) not null default 0 check (quantity_invoiced >= 0)
);

create index if not exists sales_order_lines_order_id_idx on public.sales_order_lines (order_id, position);
create index if not exists sales_order_lines_product_id_idx on public.sales_order_lines (product_id);
create index if not exists sales_order_lines_quote_line_id_idx on public.sales_order_lines (quote_line_id);

create table if not exists public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  position int not null default 0,
  product_id uuid references public.products(id) on delete set null,
  description text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  tax_rate numeric(5,2) not null check (tax_rate between 0 and 100),
  line_subtotal numeric(12,2) not null default 0,
  line_discount numeric(12,2) not null default 0,
  line_tax numeric(12,2) not null default 0,
  line_total numeric(12,2) not null default 0,
  order_line_id uuid references public.sales_order_lines(id) on delete restrict
);

create index if not exists invoice_lines_invoice_id_idx on public.invoice_lines (invoice_id, position);
create index if not exists invoice_lines_product_id_idx on public.invoice_lines (product_id);
create index if not exists invoice_lines_order_line_id_idx on public.invoice_lines (order_line_id);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  payment_date date not null default public.sales_today(),
  payment_method payment_method not null,
  reference text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references public.profiles(id) on delete set null,
  void_reason text,
  request_id uuid -- client idempotency key (double click / retry of "register payment")
);

-- Indexes -------------------------------------------------------------
create index if not exists sales_quotes_status_date_idx on public.sales_quotes (status, quote_date);
create index if not exists sales_quotes_salesperson_id_idx on public.sales_quotes (salesperson_id);
create index if not exists sales_quotes_contact_id_idx on public.sales_quotes (contact_id);
create index if not exists sales_quotes_company_id_idx on public.sales_quotes (company_id);
create index if not exists sales_quotes_created_by_idx on public.sales_quotes (created_by);
create index if not exists sales_quotes_cancelled_by_idx on public.sales_quotes (cancelled_by);
create index if not exists sales_orders_status_date_idx on public.sales_orders (status, order_date);
create index if not exists sales_orders_salesperson_id_idx on public.sales_orders (salesperson_id);
create index if not exists sales_orders_contact_id_idx on public.sales_orders (contact_id);
create index if not exists sales_orders_company_id_idx on public.sales_orders (company_id);
create index if not exists sales_orders_created_by_idx on public.sales_orders (created_by);
create index if not exists sales_orders_cancelled_by_idx on public.sales_orders (cancelled_by);
create index if not exists invoices_status_date_idx on public.invoices (status, issue_date);
create index if not exists invoices_salesperson_id_idx on public.invoices (salesperson_id);
create index if not exists invoices_contact_id_idx on public.invoices (contact_id);
create index if not exists invoices_company_id_idx on public.invoices (company_id);
create index if not exists invoices_created_by_idx on public.invoices (created_by);
create index if not exists invoices_cancelled_by_idx on public.invoices (cancelled_by);
create index if not exists sales_quotes_opportunity_id_idx on public.sales_quotes (opportunity_id);
create index if not exists sales_orders_opportunity_id_idx on public.sales_orders (opportunity_id);
create index if not exists invoices_order_id_idx on public.invoices (order_id);
create index if not exists invoices_corrects_invoice_id_idx on public.invoices (corrects_invoice_id);
create index if not exists invoices_due_date_idx on public.invoices (due_date);
create index if not exists payments_invoice_id_idx on public.payments (invoice_id);
create index if not exists payments_created_by_idx on public.payments (created_by);
create index if not exists payments_voided_by_idx on public.payments (voided_by);
create unique index if not exists sales_quotes_request_id_key on public.sales_quotes (request_id) where request_id is not null;
create unique index if not exists payments_request_id_key on public.payments (request_id) where request_id is not null;

-- Calculation triggers ------------------------------------------------
-- Line amounts: taxable base = round(gross, 2) - discount; tax rounded per line.
create or replace function public.sales_compute_line()
returns trigger
language plpgsql
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_gross numeric := new.quantity * new.unit_price;
begin
  new.line_discount := round(v_gross * new.discount_percent / 100, 2);
  new.line_subtotal := round(v_gross, 2) - new.line_discount;
  new.line_tax := round(new.line_subtotal * new.tax_rate / 100, 2);
  new.line_total := new.line_subtotal + new.line_tax;
  return new;
end;
$$;

-- Recomputes the header totals of the document(s) a line row belongs to.
create or replace function public.sales_recompute_document_totals()
returns trigger
language plpgsql
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_header text;
  v_column text;
  v_ids uuid[] := '{}';
  v_id uuid;
begin
  select m.h, m.c into v_header, v_column
  from (values
    ('sales_quote_lines', 'sales_quotes', 'quote_id'),
    ('sales_order_lines', 'sales_orders', 'order_id'),
    ('invoice_lines', 'invoices', 'invoice_id')
  ) as m(t, h, c)
  where m.t = tg_table_name;

  if tg_op <> 'INSERT' then v_ids := v_ids || (to_jsonb(old) ->> v_column)::uuid; end if;
  if tg_op <> 'DELETE' then v_ids := v_ids || (to_jsonb(new) ->> v_column)::uuid; end if;

  for v_id in select distinct unnest(v_ids) loop
    execute format(
      'update public.%I set subtotal = a.sub, discount_total = a.disc, tax_total = a.tax, total = a.sub + a.tax
         from (select coalesce(sum(line_subtotal), 0) as sub,
                      coalesce(sum(line_discount), 0) as disc,
                      coalesce(sum(line_tax), 0) as tax
                 from public.%I where %I = $1) a
        where id = $1',
      v_header, tg_table_name, v_column
    ) using v_id;
  end loop;
  return null;
end;
$$;

-- Keeps invoices.amount_paid and status in sync with the non-voided payments
-- (old and new invoice, so moving or deleting a payment also refreshes the old one).
-- Cancelled invoices are never touched.
create or replace function public.payments_recompute_invoice()
returns trigger
language plpgsql
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_ids uuid[] := '{}';
  v_id uuid;
begin
  if tg_op <> 'INSERT' then v_ids := v_ids || old.invoice_id; end if;
  if tg_op <> 'DELETE' then v_ids := v_ids || new.invoice_id; end if;

  for v_id in select distinct unnest(v_ids) loop
    update public.invoices i
       set amount_paid = p.paid,
           status = case
             when p.paid >= i.total then 'PAID'::invoice_status
             when p.paid > 0 then 'PARTIALLY_PAID'::invoice_status
             else 'ISSUED'::invoice_status
           end
      from (select coalesce(sum(amount), 0) as paid
              from public.payments
             where invoice_id = v_id and voided_at is null) p
     where i.id = v_id and i.status <> 'CANCELLED';
  end loop;
  return null;
end;
$$;

drop trigger if exists sales_quote_lines_compute on public.sales_quote_lines;
create trigger sales_quote_lines_compute
  before insert or update on public.sales_quote_lines
  for each row execute procedure public.sales_compute_line();
drop trigger if exists sales_quote_lines_totals on public.sales_quote_lines;
create trigger sales_quote_lines_totals
  after insert or update or delete on public.sales_quote_lines
  for each row execute procedure public.sales_recompute_document_totals();

drop trigger if exists sales_order_lines_compute on public.sales_order_lines;
create trigger sales_order_lines_compute
  before insert or update on public.sales_order_lines
  for each row execute procedure public.sales_compute_line();
drop trigger if exists sales_order_lines_totals on public.sales_order_lines;
create trigger sales_order_lines_totals
  after insert or update or delete on public.sales_order_lines
  for each row execute procedure public.sales_recompute_document_totals();

drop trigger if exists invoice_lines_compute on public.invoice_lines;
create trigger invoice_lines_compute
  before insert or update on public.invoice_lines
  for each row execute procedure public.sales_compute_line();
drop trigger if exists invoice_lines_totals on public.invoice_lines;
create trigger invoice_lines_totals
  after insert or update or delete on public.invoice_lines
  for each row execute procedure public.sales_recompute_document_totals();

drop trigger if exists sales_quotes_set_updated_at on public.sales_quotes;
create trigger sales_quotes_set_updated_at
  before update on public.sales_quotes
  for each row execute procedure set_updated_at();
drop trigger if exists sales_orders_set_updated_at on public.sales_orders;
create trigger sales_orders_set_updated_at
  before update on public.sales_orders
  for each row execute procedure set_updated_at();
drop trigger if exists invoices_set_updated_at on public.invoices;
create trigger invoices_set_updated_at
  before update on public.invoices
  for each row execute procedure set_updated_at();

drop trigger if exists payments_recompute_invoice on public.payments;
create trigger payments_recompute_invoice
  after insert or update or delete on public.payments
  for each row execute procedure public.payments_recompute_invoice();

-- RLS: read-only for authenticated; every write goes through security definer RPCs ------
alter table public.sales_quotes enable row level security;
alter table public.sales_quote_lines enable row level security;
alter table public.sales_orders enable row level security;
alter table public.sales_order_lines enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.payments enable row level security;

drop policy if exists "sales_quotes_select" on public.sales_quotes;
drop policy if exists "sales_orders_select" on public.sales_orders;
drop policy if exists "sales_quote_lines_select" on public.sales_quote_lines;
drop policy if exists "sales_order_lines_select" on public.sales_order_lines;
drop policy if exists "invoices_select" on public.invoices;
drop policy if exists "invoice_lines_select" on public.invoice_lines;
drop policy if exists "payments_select" on public.payments;

create policy "sales_quotes_select" on public.sales_quotes
  for select to authenticated using (
    (public.can_sell() and (salesperson_id = auth.uid() or created_by = auth.uid()))
    or public.can_manage_invoices()
  );
create policy "sales_orders_select" on public.sales_orders
  for select to authenticated using (
    (public.can_sell() and (salesperson_id = auth.uid() or created_by = auth.uid()))
    or public.can_manage_invoices()
  );
-- Line visibility follows the parent (the subquery is itself filtered by the parent policy).
create policy "sales_quote_lines_select" on public.sales_quote_lines
  for select to authenticated using (exists (select 1 from public.sales_quotes q where q.id = sales_quote_lines.quote_id));
create policy "sales_order_lines_select" on public.sales_order_lines
  for select to authenticated using (exists (select 1 from public.sales_orders o where o.id = sales_order_lines.order_id));
create policy "invoices_select" on public.invoices
  for select to authenticated using (public.can_manage_invoices());
create policy "invoice_lines_select" on public.invoice_lines
  for select to authenticated using (public.can_manage_invoices());
create policy "payments_select" on public.payments
  for select to authenticated using (public.can_manage_invoices());

-- ---------------------------------------------------------------------
-- 3) Functions (every write to sales documents goes through these RPCs)
-- ---------------------------------------------------------------------

-- Same visibility rule as the sales_quotes / sales_orders select policies.
-- Never null: `uid in (x, null)` is null when it does not match, which an IF would not reject.
create or replace function public.sales_can_access(p_salesperson_id uuid, p_created_by uuid)
returns boolean
language sql
stable
security definer
set search_path = public
set statement_timeout = '5s'
as $$
  select public.can_manage_invoices()
      or (public.can_sell() and coalesce(auth.uid() in (p_salesperson_id, p_created_by), false));
$$;

-- Derives the invoicing status of an order from its lines; cancelled orders are left alone.
-- Without invoiced quantity the order falls back to DELIVERED or CONFIRMED.
create or replace function public.sales_refresh_order_status(p_order_id uuid)
returns void
language sql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
  update public.sales_orders o
     set status = case
           when l.pending = 0 then 'INVOICED'::sales_order_status
           when l.invoiced > 0 then 'PARTIALLY_INVOICED'::sales_order_status
           when o.status in ('PARTIALLY_INVOICED', 'INVOICED') then
             case when o.delivered_at is not null then 'DELIVERED'::sales_order_status
                  else 'CONFIRMED'::sales_order_status end
           else o.status
         end
    from (select count(*) filter (where quantity_invoiced < quantity) as pending,
                 count(*) filter (where quantity_invoiced > 0) as invoiced
            from public.sales_order_lines
           where order_id = p_order_id) l
   where o.id = p_order_id and o.status <> 'CANCELLED';
$$;

revoke execute on function public.sales_can_access(uuid, uuid),
  public.sales_refresh_order_status(uuid) from public, anon, authenticated, service_role;

-- Quotes --------------------------------------------------------------
create or replace function public.save_quote(p_quote jsonb, p_lines jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := nullif(p_quote ->> 'id', '')::uuid;
  v_existing public.sales_quotes%rowtype;
  v_contact public.contacts%rowtype;
  v_company public.companies%rowtype;
  v_contact_id uuid := nullif(p_quote ->> 'contact_id', '')::uuid;
  v_company_id uuid := nullif(p_quote ->> 'company_id', '')::uuid;
  v_opportunity_id uuid := nullif(p_quote ->> 'opportunity_id', '')::uuid;
  v_salesperson_id uuid;
  v_quote_date date;
  v_valid_until date;
  v_customer_name text;
  v_customer_address text;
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
  if v_contact_id is not null then
    select * into v_contact from public.contacts where id = v_contact_id;
    if not found then
      raise exception 'Contacto no encontrado' using errcode = 'P0001';
    end if;
    v_company_id := coalesce(v_company_id, v_contact.company_id);
  end if;
  if v_company_id is not null then
    select * into v_company from public.companies where id = v_company_id;
    if not found then
      raise exception 'Empresa no encontrada' using errcode = 'P0001';
    end if;
  end if;
  v_customer_name := coalesce(
    nullif(btrim(p_quote ->> 'customer_name'), ''),
    v_company.name,
    nullif(concat_ws(' ', v_contact.first_name, v_contact.last_name), '')
  );
  if v_customer_name is null then
    raise exception 'Indica un cliente' using errcode = 'P0001';
  end if;
  v_customer_address := nullif(concat_ws(', ',
    coalesce(v_company.address, v_contact.address),
    nullif(concat_ws(' ', coalesce(v_company.postal_code, v_contact.postal_code),
                          coalesce(v_company.city, v_contact.city)), ''),
    coalesce(v_company.country, v_contact.country)), '');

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
  if not v_admin and v_salesperson_id is distinct from coalesce(v_existing.salesperson_id, v_uid) then
    raise exception 'Solo un administrador puede asignar otro comercial' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_salesperson_id and (role = 'ADMIN' or sales_enabled)
  ) then
    raise exception 'El comercial seleccionado no puede vender' using errcode = 'P0001';
  end if;

  v_quote_date := coalesce(nullif(p_quote ->> 'quote_date', '')::date, v_existing.quote_date, public.sales_today());
  v_valid_until := coalesce(
    nullif(p_quote ->> 'valid_until', '')::date,
    v_existing.valid_until,
    v_quote_date + (select quote_validity_days from public.company_settings)
  );
  if v_valid_until < v_quote_date then
    raise exception 'La validez no puede ser anterior a la fecha del presupuesto' using errcode = 'P0001';
  end if;

  -- Lines are validated here so the user gets Spanish messages instead of constraint names.
  if jsonb_typeof(v_lines) <> 'array' then
    raise exception 'Las líneas del presupuesto no son válidas' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(v_lines) l where coalesce(btrim(l ->> 'description'), '') = '') then
    raise exception 'Cada línea necesita una descripción' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(v_lines) l where coalesce((l ->> 'quantity')::numeric, 0) <= 0) then
    raise exception 'La cantidad de cada línea debe ser mayor que cero' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_lines) l
    where (l ->> 'quantity')::numeric <> round((l ->> 'quantity')::numeric, 3)
  ) then
    raise exception 'La cantidad no puede tener más de tres decimales' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(v_lines) l where coalesce((l ->> 'unit_price')::numeric, -1) < 0) then
    raise exception 'El precio de cada línea no puede ser negativo' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_lines) l
    where coalesce((l ->> 'discount_percent')::numeric, 0) not between 0 and 100
       or coalesce((l ->> 'tax_rate')::numeric, -1) not between 0 and 100
  ) then
    raise exception 'El descuento y el IVA deben estar entre 0 y 100' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_lines) l
    where nullif(l ->> 'product_id', '') is not null
      and not exists (select 1 from public.products p where p.id = (l ->> 'product_id')::uuid)
  ) then
    raise exception 'Producto no encontrado' using errcode = 'P0001';
  end if;

  if v_id is null then
    insert into public.sales_quotes (
      number, contact_id, company_id, customer_name, customer_tax_id, customer_email, customer_phone,
      customer_address, salesperson_id, currency, notes, created_by, opportunity_id, quote_date, valid_until, terms,
      request_id
    )
    values (
      public.next_document_number('quote'), v_contact_id, v_company_id, v_customer_name, v_company.tax_id,
      coalesce(v_contact.email, v_company.email), coalesce(v_contact.phone, v_company.phone), v_customer_address,
      v_salesperson_id, (select currency from public.company_settings), p_quote ->> 'notes', v_uid,
      v_opportunity_id, v_quote_date, v_valid_until, p_quote ->> 'terms', v_request_id
    )
    returning id into v_id;
  else
    update public.sales_quotes
       set contact_id = v_contact_id,
           company_id = v_company_id,
           customer_name = v_customer_name,
           customer_tax_id = v_company.tax_id,
           customer_email = coalesce(v_contact.email, v_company.email),
           customer_phone = coalesce(v_contact.phone, v_company.phone),
           customer_address = v_customer_address,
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

-- Transitions: DRAFT->SENT (needs lines), SENT->DRAFT, SENT->ACCEPTED/REJECTED,
-- DRAFT/SENT/ACCEPTED->CANCELLED. Setting the current status again is a no-op (double click).
create or replace function public.set_quote_status(p_quote_id uuid, p_status quote_status, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_quote public.sales_quotes%rowtype;
begin
  if not public.can_sell() then
    raise exception 'No tienes permiso para vender' using errcode = 'P0001';
  end if;

  select * into v_quote from public.sales_quotes where id = p_quote_id for update;
  if not found or not public.sales_can_access(v_quote.salesperson_id, v_quote.created_by) then
    raise exception 'Presupuesto no encontrado' using errcode = 'P0001';
  end if;
  if v_quote.status = p_status then
    return;
  end if;
  if not (
    (v_quote.status = 'DRAFT' and p_status in ('SENT', 'CANCELLED'))
    or (v_quote.status = 'SENT' and p_status in ('DRAFT', 'ACCEPTED', 'REJECTED', 'CANCELLED'))
    or (v_quote.status = 'ACCEPTED' and p_status = 'CANCELLED')
  ) then
    raise exception 'Cambio de estado no permitido para este presupuesto' using errcode = 'P0001';
  end if;

  if p_status = 'SENT' and not exists (select 1 from public.sales_quote_lines where quote_id = p_quote_id) then
    raise exception 'El presupuesto no tiene líneas' using errcode = 'P0001';
  end if;
  if p_status = 'ACCEPTED' and v_quote.valid_until < public.sales_today() then
    raise exception 'El presupuesto ha caducado' using errcode = 'P0001';
  end if;
  if p_status = 'CANCELLED' and exists (select 1 from public.sales_orders where quote_id = p_quote_id) then
    raise exception 'El presupuesto ya tiene un pedido' using errcode = 'P0001';
  end if;

  update public.sales_quotes
     set status = p_status,
         sent_at = case when p_status = 'SENT' then now() else sent_at end,
         accepted_at = case when p_status = 'ACCEPTED' then now() else accepted_at end,
         rejected_at = case when p_status = 'REJECTED' then now() else rejected_at end,
         cancelled_at = case when p_status = 'CANCELLED' then now() else cancelled_at end,
         cancelled_by = case when p_status = 'CANCELLED' then auth.uid() else cancelled_by end,
         cancel_reason = case when p_status = 'CANCELLED' then nullif(btrim(p_reason), '') else cancel_reason end
   where id = p_quote_id;

  if p_status = 'SENT' and v_quote.opportunity_id is not null then
    update public.opportunities
       set stage = 'PROPOSITION'
     where id = v_quote.opportunity_id and stage in ('NEW', 'QUALIFIED');
  end if;
end;
$$;

-- Idempotent: the quote row lock serialises concurrent calls and the later one returns the same order.
create or replace function public.confirm_quote(p_quote_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_quote public.sales_quotes%rowtype;
  v_order_id uuid;
begin
  if not public.can_sell() then
    raise exception 'No tienes permiso para vender' using errcode = 'P0001';
  end if;

  select * into v_quote from public.sales_quotes where id = p_quote_id for update;
  if not found or not public.sales_can_access(v_quote.salesperson_id, v_quote.created_by) then
    raise exception 'Presupuesto no encontrado' using errcode = 'P0001';
  end if;

  select id into v_order_id from public.sales_orders where quote_id = p_quote_id;
  if found then
    return v_order_id;
  end if;
  if v_quote.status <> 'ACCEPTED' then
    raise exception 'Solo se pueden confirmar presupuestos aceptados' using errcode = 'P0001';
  end if;

  insert into public.sales_orders (
    number, contact_id, company_id, customer_name, customer_tax_id, customer_email, customer_phone,
    customer_address, salesperson_id, currency, notes, created_by, quote_id, opportunity_id
  )
  values (
    public.next_document_number('order'), v_quote.contact_id, v_quote.company_id, v_quote.customer_name,
    v_quote.customer_tax_id, v_quote.customer_email, v_quote.customer_phone, v_quote.customer_address,
    v_quote.salesperson_id, v_quote.currency, v_quote.notes, auth.uid(), p_quote_id, v_quote.opportunity_id
  )
  returning id into v_order_id;

  insert into public.sales_order_lines (
    order_id, position, product_id, description, quantity, unit_price, discount_percent, tax_rate, quote_line_id
  )
  select v_order_id, position, product_id, description, quantity, unit_price, discount_percent, tax_rate, id
    from public.sales_quote_lines
   where quote_id = p_quote_id;

  if v_quote.opportunity_id is not null then
    update public.opportunities
       set stage = 'WON', value = v_quote.total
     where id = v_quote.opportunity_id;
  end if;

  return v_order_id;
end;
$$;

-- Orders --------------------------------------------------------------
-- Manual workflow moves forward only: CONFIRMED -> PROCESSING -> READY -> DELIVERED.
-- DELIVERED on a (partially) invoiced order records the delivery and keeps the invoicing status.
-- Stock moves exactly once: on delivery, and back on cancellation of a delivered order.
create or replace function public.set_order_status(p_order_id uuid, p_status sales_order_status, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_order public.sales_orders%rowtype;
  v_steps sales_order_status[] := array['CONFIRMED', 'PROCESSING', 'READY', 'DELIVERED']::sales_order_status[];
  v_stock_sign int := 0;
begin
  if not public.can_sell() then
    raise exception 'No tienes permiso para vender' using errcode = 'P0001';
  end if;

  select * into v_order from public.sales_orders where id = p_order_id for update;
  if not found or not public.sales_can_access(v_order.salesperson_id, v_order.created_by) then
    raise exception 'Pedido no encontrado' using errcode = 'P0001';
  end if;
  if v_order.status = p_status or (p_status = 'DELIVERED' and v_order.delivered_at is not null) then
    return;
  end if;

  if p_status = 'CANCELLED' then
    if exists (select 1 from public.invoices where order_id = p_order_id and status <> 'CANCELLED') then
      raise exception 'No se puede cancelar un pedido con facturas activas' using errcode = 'P0001';
    end if;
    if v_order.delivered_at is not null then
      v_stock_sign := 1;
    end if;
  elsif v_order.status = 'CANCELLED'
     or p_status not in ('PROCESSING', 'READY', 'DELIVERED')
     -- once invoicing started, only the delivery can still be recorded
     or (v_order.status in ('PARTIALLY_INVOICED', 'INVOICED') and p_status <> 'DELIVERED')
     or (v_order.status not in ('PARTIALLY_INVOICED', 'INVOICED')
         and array_position(v_steps, p_status) <= coalesce(array_position(v_steps, v_order.status), 0)) then
    raise exception 'Cambio de estado no permitido para este pedido' using errcode = 'P0001';
  elsif p_status = 'DELIVERED' then
    v_stock_sign := -1;
  end if;

  if v_stock_sign <> 0 then
    update public.products p
       set stock_quantity = p.stock_quantity + v_stock_sign * l.quantity
      from (select product_id, sum(quantity) as quantity
              from public.sales_order_lines
             where order_id = p_order_id and product_id is not null
             group by product_id) l
     where p.id = l.product_id and p.track_stock;
  end if;

  update public.sales_orders
     set status = case when p_status = 'DELIVERED' and status in ('PARTIALLY_INVOICED', 'INVOICED')
                       then status else p_status end,
         delivered_at = case when p_status = 'DELIVERED' then now() else delivered_at end,
         cancelled_at = case when p_status = 'CANCELLED' then now() else cancelled_at end,
         cancelled_by = case when p_status = 'CANCELLED' then auth.uid() else cancelled_by end,
         cancel_reason = case when p_status = 'CANCELLED' then nullif(btrim(p_reason), '') else cancel_reason end
   where id = p_order_id;
end;
$$;

-- Invoices ------------------------------------------------------------
-- p_lines: [{order_line_id, quantity}] (quantity 0 skips the line); null invoices everything still pending.
create or replace function public.create_invoice_from_order(
  p_order_id uuid,
  p_lines jsonb,
  p_issue_date date default public.sales_today(),
  p_due_date date default null,
  p_notes text default null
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
begin
  if not public.can_manage_invoices() then
    raise exception 'No tienes permiso para gestionar facturas' using errcode = 'P0001';
  end if;

  select * into v_order from public.sales_orders where id = p_order_id for update;
  if not found then
    raise exception 'Pedido no encontrado' using errcode = 'P0001';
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
    customer_address, salesperson_id, currency, notes, created_by, order_id, issue_date, due_date
  )
  values (
    public.next_document_number('invoice'), v_order.contact_id, v_order.company_id, v_order.customer_name,
    v_order.customer_tax_id, v_order.customer_email, v_order.customer_phone, v_order.customer_address,
    v_order.salesperson_id, v_order.currency, nullif(btrim(p_notes), ''), auth.uid(), p_order_id,
    v_issue_date, v_due_date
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

create or replace function public.cancel_invoice(p_invoice_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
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

  -- The order lock serialises with create_invoice_from_order on the same order.
  perform 1 from public.sales_orders where id = v_invoice.order_id for update;

  update public.sales_order_lines l
     set quantity_invoiced = l.quantity_invoiced - i.quantity
    from (select order_line_id, sum(quantity) as quantity
            from public.invoice_lines
           where invoice_id = p_invoice_id and order_line_id is not null
           group by order_line_id) i
   where l.id = i.order_line_id;

  update public.invoices
     set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = nullif(btrim(p_reason), '')
   where id = p_invoice_id;

  perform public.sales_refresh_order_status(v_invoice.order_id);
end;
$$;

-- Payments ------------------------------------------------------------
-- invoices.amount_paid and status are kept in sync by the payments_recompute_invoice trigger.
-- p_request_id makes retries idempotent: a repeated key returns the payment it created.
create or replace function public.register_payment(
  p_invoice_id uuid,
  p_amount numeric,
  p_payment_date date default public.sales_today(),
  p_method payment_method default 'TRANSFER',
  p_reference text default null,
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
  v_invoice public.invoices%rowtype;
  v_payment_id uuid;
  v_request_invoice_id uuid;
begin
  if not public.can_manage_invoices() then
    raise exception 'No tienes permiso para gestionar facturas' using errcode = 'P0001';
  end if;

  select * into v_invoice from public.invoices where id = p_invoice_id for update;
  if not found then
    raise exception 'Factura no encontrada' using errcode = 'P0001';
  end if;
  -- Checked before the status rules: the retry of a payment that settled the invoice must still succeed.
  if p_request_id is not null then
    select id, invoice_id into v_payment_id, v_request_invoice_id from public.payments where request_id = p_request_id;
    if found then
      if v_request_invoice_id <> p_invoice_id then
        raise exception 'La solicitud ya se usó para otro documento' using errcode = 'P0001';
      end if;
      return v_payment_id;
    end if;
  end if;
  if v_invoice.status = 'CANCELLED' then
    raise exception 'No se pueden registrar pagos en una factura cancelada' using errcode = 'P0001';
  end if;
  if v_invoice.status = 'PAID' then
    raise exception 'La factura ya está pagada' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'El importe del pago debe ser mayor que cero' using errcode = 'P0001';
  end if;
  if p_amount > v_invoice.amount_due then
    raise exception 'El pago supera el importe pendiente (% €)',
      translate(to_char(v_invoice.amount_due, 'FM999,999,999,990.00'), ',.', '.,')
      using errcode = 'P0001';
  end if;
  if p_amount <> round(p_amount, 2) then
    raise exception 'El importe no puede tener más de dos decimales' using errcode = 'P0001';
  end if;

  insert into public.payments (
    invoice_id, amount, payment_date, payment_method, reference, notes, created_by, request_id
  )
  values (
    p_invoice_id, p_amount, coalesce(p_payment_date, public.sales_today()), coalesce(p_method, 'TRANSFER'),
    nullif(btrim(p_reference), ''), nullif(btrim(p_notes), ''), auth.uid(), p_request_id
  )
  returning id into v_payment_id;

  return v_payment_id;
end;
$$;

create or replace function public.void_payment(p_payment_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
set statement_timeout = '5s'
as $$
declare
  v_invoice_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Solo un administrador puede anular pagos' using errcode = 'P0001';
  end if;

  select invoice_id into v_invoice_id from public.payments where id = p_payment_id;
  if not found then
    raise exception 'Pago no encontrado' using errcode = 'P0001';
  end if;
  -- Lock the invoice first (same order as register_payment), then the payment.
  perform 1 from public.invoices where id = v_invoice_id for update;
  perform 1 from public.payments where id = p_payment_id and voided_at is null for update;
  if not found then
    return;
  end if;

  update public.payments
     set voided_at = now(), voided_by = auth.uid(), void_reason = nullif(btrim(p_reason), '')
   where id = p_payment_id;
end;
$$;

-- Reporting -----------------------------------------------------------
-- Invoice managers (and admins) see every document; other sellers only their own quotes and
-- orders, and every invoice-based figure is 0 or empty for them.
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
  v_all boolean := public.can_manage_invoices();
  v_admin boolean := public.is_admin();
  v_today date := public.sales_today();
  v_month date := date_trunc('month', public.sales_today())::date;
  v_months int := least(greatest(coalesce(p_months, 12), 1), 36);
  v_from date;
  v_result jsonb;
begin
  if not public.can_sell() then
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

revoke execute on function
  public.save_quote(jsonb, jsonb),
  public.set_quote_status(uuid, quote_status, text),
  public.confirm_quote(uuid),
  public.set_order_status(uuid, sales_order_status, text),
  public.create_invoice_from_order(uuid, jsonb, date, date, text),
  public.cancel_invoice(uuid, text),
  public.register_payment(uuid, numeric, date, payment_method, text, text, uuid),
  public.void_payment(uuid, text),
  public.sales_report(int)
from public, anon;
grant execute on function
  public.save_quote(jsonb, jsonb),
  public.set_quote_status(uuid, quote_status, text),
  public.confirm_quote(uuid),
  public.set_order_status(uuid, sales_order_status, text),
  public.create_invoice_from_order(uuid, jsonb, date, date, text),
  public.cancel_invoice(uuid, text),
  public.register_payment(uuid, numeric, date, payment_method, text, text, uuid),
  public.void_payment(uuid, text),
  public.sales_report(int)
to authenticated;

notify pgrst, 'reload schema';
