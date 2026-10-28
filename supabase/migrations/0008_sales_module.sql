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
  rejected_at timestamptz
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
  void_reason text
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

-- Keeps invoices.amount_paid and status in sync with the non-voided payments.
create or replace function public.payments_recompute_invoice()
returns trigger
language plpgsql
set search_path = public
set statement_timeout = '5s'
as $$
begin
  update public.invoices i
     set amount_paid = p.paid,
         status = case
           when p.paid > 0 and p.paid >= i.total then 'PAID'::invoice_status
           when p.paid > 0 then 'PARTIALLY_PAID'::invoice_status
           else 'ISSUED'::invoice_status
         end
    from (select coalesce(sum(amount), 0) as paid
            from public.payments
           where invoice_id = new.invoice_id and voided_at is null) p
   where i.id = new.invoice_id and i.status <> 'CANCELLED';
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
  after insert or update on public.payments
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
  for select to authenticated using (exists (select 1 from public.sales_quotes q where q.id = quote_id));
create policy "sales_order_lines_select" on public.sales_order_lines
  for select to authenticated using (exists (select 1 from public.sales_orders o where o.id = order_id));
create policy "invoices_select" on public.invoices
  for select to authenticated using (public.can_manage_invoices());
create policy "invoice_lines_select" on public.invoice_lines
  for select to authenticated using (public.can_manage_invoices());
create policy "payments_select" on public.payments
  for select to authenticated using (public.can_manage_invoices());

notify pgrst, 'reload schema';
