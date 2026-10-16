-- =========================================================
-- CRM - Migración inicial
-- Tablas: companies, contacts, requests
-- Incluye: PKs, FKs, índices, constraints, RLS y policies
-- =========================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------
-- Función genérica para mantener updated_at
-- ---------------------------------------------------------
create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- ---------------------------------------------------------
-- Enum de estado de solicitud
-- ---------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'request_status') then
    create type request_status as enum ('NEW', 'IN_PROGRESS', 'CONTACTED', 'COMPLETED', 'CANCELLED');
  end if;
end$$;

-- =========================================================
-- COMPANIES
-- =========================================================
create table if not exists companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  normalized_name text not null,
  trade_name text,
  tax_id text,
  email text,
  phone text,
  website text,
  address text,
  city text,
  postal_code text,
  country text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint companies_name_length check (char_length(name) between 1 and 200)
);

create unique index if not exists companies_normalized_name_key on companies (normalized_name);
create index if not exists companies_name_idx on companies (name);

create trigger companies_set_updated_at
  before update on companies
  for each row execute procedure set_updated_at();

-- =========================================================
-- CONTACTS
-- =========================================================
create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies(id) on delete set null,
  first_name text not null,
  last_name text,
  email text not null,
  normalized_email text not null,
  phone text,
  job_title text,
  address text,
  city text,
  postal_code text,
  country text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contacts_first_name_length check (char_length(first_name) between 1 and 100),
  constraint contacts_email_format check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);

create unique index if not exists contacts_normalized_email_key on contacts (normalized_email);
create index if not exists contacts_company_id_idx on contacts (company_id);
create index if not exists contacts_name_idx on contacts (first_name, last_name);

create trigger contacts_set_updated_at
  before update on contacts
  for each row execute procedure set_updated_at();

-- =========================================================
-- REQUESTS
-- =========================================================
create table if not exists requests (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references contacts(id) on delete cascade,
  company_id uuid references companies(id) on delete set null,
  subject text not null,
  message text not null,
  status request_status not null default 'NEW',
  source text not null default 'public_form',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint requests_subject_length check (char_length(subject) between 1 and 200),
  constraint requests_message_length check (char_length(message) between 1 and 5000)
);

create index if not exists requests_contact_id_idx on requests (contact_id);
create index if not exists requests_company_id_idx on requests (company_id);
create index if not exists requests_status_idx on requests (status);
create index if not exists requests_created_at_idx on requests (created_at desc);

create trigger requests_set_updated_at
  before update on requests
  for each row execute procedure set_updated_at();

-- =========================================================
-- ROW LEVEL SECURITY
-- =========================================================
alter table companies enable row level security;
alter table contacts enable row level security;
alter table requests enable row level security;

-- Solo usuarios autenticados del CRM pueden leer/escribir.
-- El formulario público NUNCA usa estas policies: escribe a través de un
-- Route Handler server-side que usa la service role key.

create policy "authenticated_select_companies" on companies
  for select to authenticated using (true);
create policy "authenticated_insert_companies" on companies
  for insert to authenticated with check (true);
create policy "authenticated_update_companies" on companies
  for update to authenticated using (true) with check (true);
create policy "authenticated_delete_companies" on companies
  for delete to authenticated using (true);

create policy "authenticated_select_contacts" on contacts
  for select to authenticated using (true);
create policy "authenticated_insert_contacts" on contacts
  for insert to authenticated with check (true);
create policy "authenticated_update_contacts" on contacts
  for update to authenticated using (true) with check (true);
create policy "authenticated_delete_contacts" on contacts
  for delete to authenticated using (true);

create policy "authenticated_select_requests" on requests
  for select to authenticated using (true);
create policy "authenticated_insert_requests" on requests
  for insert to authenticated with check (true);
create policy "authenticated_update_requests" on requests
  for update to authenticated using (true) with check (true);
create policy "authenticated_delete_requests" on requests
  for delete to authenticated using (true);

-- No se crean policies para "anon": por defecto, con RLS activado y sin
-- policies para ese rol, el acceso queda denegado (test #8 del enunciado).
