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
create policy "company_settings_select_sellers" on public.company_settings
  for select to authenticated using (public.can_sell());
create policy "company_settings_admin_write" on public.company_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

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
  v_year int := extract(year from current_date)::int;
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

revoke execute on function public.next_document_number(text) from public, anon, authenticated;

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

notify pgrst, 'reload schema';
