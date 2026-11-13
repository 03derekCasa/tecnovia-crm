-- =====================================================================
-- 0015 - Catalog and salespeople views as invoker views over private functions
-- products_catalog and salespeople (0008) were security definer views so sellers could read the catalog (never
-- cost_price) and salespeople names despite the RLS of products/profiles. The Supabase linter flags that
-- (0010_security_definer_view). The owner-rights read now lives in security definer functions in the
-- unexposed schema private, and the views become security invoker views over them: same names, columns and grants,
-- so application code is unchanged. Visibility is still decided by can_sell().
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- =====================================================================

-- Not in the API's exposed schemas, so its functions are not callable over PostgREST (lints 0028/0029).
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- Same columns and order as the 0008 views. Function result columns cannot carry numeric typmods, so the view
-- casts them back below to keep the exact 0008 column types (create or replace view cannot change them).
create or replace function private.products_catalog()
returns table (
  id uuid,
  name text,
  description text,
  sku text,
  barcode text,
  category_id uuid,
  sale_price numeric,
  tax_rate numeric,
  stock_quantity numeric,
  minimum_stock numeric,
  track_stock boolean,
  active boolean,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
  select p.id, p.name, p.description, p.sku, p.barcode, p.category_id, p.sale_price, p.tax_rate,
         p.stock_quantity, p.minimum_stock, p.track_stock, p.active, p.created_at, p.updated_at
  from public.products p
  where public.can_sell();
$$;

-- Salespeople (names only) without widening access to profiles personal data.
create or replace function private.salespeople()
returns table (
  id uuid,
  first_name text,
  last_name text,
  email text,
  role public.app_role
)
language sql
stable
security definer
set search_path = ''
set statement_timeout = '5s'
as $$
  select p.id, p.first_name, p.last_name, p.email, p.role
  from public.profiles p
  where (p.role = 'ADMIN' or p.sales_enabled) and public.can_sell();
$$;

revoke all on function private.products_catalog(), private.salespeople() from public, anon;
grant execute on function private.products_catalog(), private.salespeople() to authenticated, service_role;

create or replace view public.products_catalog with (security_invoker = on) as
select id, name, description, sku, barcode, category_id, sale_price::numeric(12,2) as sale_price,
       tax_rate::numeric(5,2) as tax_rate, stock_quantity::numeric(12,3) as stock_quantity,
       minimum_stock::numeric(12,3) as minimum_stock, track_stock, active, created_at, updated_at
from private.products_catalog();

create or replace view public.salespeople with (security_invoker = on) as
select * from private.salespeople();

revoke all on public.products_catalog, public.salespeople from public, anon;
grant select on public.products_catalog, public.salespeople to authenticated;
