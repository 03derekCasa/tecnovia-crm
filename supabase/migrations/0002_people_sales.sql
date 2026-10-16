-- =========================================================
-- Tecnovia CRM v2
-- Roles, RRHH, nóminas, documentos, ausencias/coberturas,
-- solicitudes internas y pipeline comercial Kanban.
-- También desacopla las solicitudes públicas de los contactos.
-- =========================================================

create extension if not exists "pgcrypto";

create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- ---------- ENUMS ---------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_type where typname = 'app_role') then
    create type app_role as enum ('ADMIN', 'EMPLOYEE');
  end if;
  if not exists (select 1 from pg_type where typname = 'employee_request_status') then
    create type employee_request_status as enum ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
  end if;
  if not exists (select 1 from pg_type where typname = 'employee_request_type') then
    create type employee_request_type as enum ('GENERAL', 'HR', 'DOCUMENT', 'PAYROLL', 'SCHEDULE', 'OTHER');
  end if;
  if not exists (select 1 from pg_type where typname = 'absence_type') then
    create type absence_type as enum ('VACATION', 'PERSONAL', 'MEDICAL', 'REMOTE', 'OTHER');
  end if;
  if not exists (select 1 from pg_type where typname = 'absence_status') then
    create type absence_status as enum ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
  end if;
  if not exists (select 1 from pg_type where typname = 'coverage_status') then
    create type coverage_status as enum ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED');
  end if;
  if not exists (select 1 from pg_type where typname = 'opportunity_stage') then
    create type opportunity_stage as enum ('NEW', 'QUALIFIED', 'PROPOSITION', 'WON', 'LOST');
  end if;
end $$;

-- ---------- PERFILES / ROLES ---------------------------------------------
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role app_role not null default 'EMPLOYEE',
  first_name text,
  last_name text,
  phone text,
  job_title text,
  department text,
  address text,
  city text,
  postal_code text,
  country text,
  emergency_contact text,
  start_date date,
  avatar_url text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Los usuarios que ya existían antes de esta migración se consideran admins.
insert into profiles (id, email, role)
select id, coalesce(email, ''), 'ADMIN'::app_role
from auth.users
on conflict (id) do nothing;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, coalesce(new.email, ''), 'EMPLOYEE')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists(
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'ADMIN'
  );
$$;

grant execute on function public.is_admin() to authenticated;

-- ---------- SOLICITUDES PÚBLICAS SIN CREAR CONTACTO ----------------------
-- A partir de ahora una solicitud puede existir sin contacto. Conserva los
-- datos enviados por el lead y el admin decide cuándo convertirlo/vincularlo.
alter table requests alter column contact_id drop not null;
alter table requests add column if not exists lead_first_name text;
alter table requests add column if not exists lead_last_name text;
alter table requests add column if not exists lead_email text;
alter table requests add column if not exists lead_phone text;
alter table requests add column if not exists lead_company_name text;
create index if not exists requests_lead_email_idx on requests (lower(lead_email));

-- ---------- NÓMINAS -------------------------------------------------------
create table if not exists payrolls (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references profiles(id) on delete cascade,
  period_year int not null check (period_year between 2000 and 2200),
  period_month int not null check (period_month between 1 and 12),
  gross_amount numeric(12,2) not null default 0,
  net_amount numeric(12,2) not null default 0,
  currency text not null default 'EUR',
  status text not null default 'PUBLISHED' check (status in ('DRAFT','PUBLISHED')),
  file_name text,
  file_url text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(employee_id, period_year, period_month)
);
create index if not exists payrolls_employee_idx on payrolls(employee_id, period_year desc, period_month desc);

-- ---------- DOCUMENTOS DE EMPLEADO ---------------------------------------
create table if not exists employee_documents (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references profiles(id) on delete cascade,
  title text not null,
  category text not null default 'GENERAL',
  file_name text,
  file_url text,
  expires_at date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists employee_documents_employee_idx on employee_documents(employee_id, created_at desc);

-- ---------- SOLICITUDES INTERNAS -----------------------------------------
create table if not exists employee_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references profiles(id) on delete cascade,
  type employee_request_type not null default 'GENERAL',
  subject text not null,
  message text not null,
  status employee_request_status not null default 'PENDING',
  admin_response text,
  reviewed_by uuid references profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists employee_requests_requester_idx on employee_requests(requester_id, created_at desc);
create index if not exists employee_requests_status_idx on employee_requests(status, created_at desc);

-- ---------- AUSENCIAS Y COBERTURAS ---------------------------------------
create table if not exists absences (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references profiles(id) on delete cascade,
  type absence_type not null,
  start_date date not null,
  end_date date not null,
  reason text,
  status absence_status not null default 'PENDING',
  reviewed_by uuid references profiles(id) on delete set null,
  reviewed_at timestamptz,
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint absence_date_order check (end_date >= start_date)
);
create index if not exists absences_employee_dates_idx on absences(employee_id, start_date, end_date);
create index if not exists absences_status_idx on absences(status, start_date);

create table if not exists coverage_requests (
  id uuid primary key default gen_random_uuid(),
  absence_id uuid not null references absences(id) on delete cascade,
  requester_id uuid not null references profiles(id) on delete cascade,
  requested_cover_user_id uuid not null references profiles(id) on delete cascade,
  message text,
  status coverage_status not null default 'PENDING',
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint coverage_not_self check (requester_id <> requested_cover_user_id)
);
create index if not exists coverage_cover_user_idx on coverage_requests(requested_cover_user_id, status, created_at desc);

-- ---------- PIPELINE / OPORTUNIDADES KANBAN ------------------------------
create table if not exists opportunities (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  contact_id uuid references contacts(id) on delete set null,
  company_id uuid references companies(id) on delete set null,
  request_id uuid references requests(id) on delete set null,
  owner_id uuid references profiles(id) on delete set null,
  stage opportunity_stage not null default 'NEW',
  value numeric(12,2) not null default 0,
  currency text not null default 'EUR',
  probability int not null default 10 check (probability between 0 and 100),
  expected_close_date date,
  notes text,
  position int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists opportunities_stage_position_idx on opportunities(stage, position, created_at);
create index if not exists opportunities_owner_idx on opportunities(owner_id, stage);

-- ---------- UPDATED_AT ----------------------------------------------------
drop trigger if exists profiles_set_updated_at on profiles;
create trigger profiles_set_updated_at before update on profiles for each row execute procedure set_updated_at();
drop trigger if exists payrolls_set_updated_at on payrolls;
create trigger payrolls_set_updated_at before update on payrolls for each row execute procedure set_updated_at();
drop trigger if exists employee_documents_set_updated_at on employee_documents;
create trigger employee_documents_set_updated_at before update on employee_documents for each row execute procedure set_updated_at();
drop trigger if exists employee_requests_set_updated_at on employee_requests;
create trigger employee_requests_set_updated_at before update on employee_requests for each row execute procedure set_updated_at();
drop trigger if exists absences_set_updated_at on absences;
create trigger absences_set_updated_at before update on absences for each row execute procedure set_updated_at();
drop trigger if exists coverage_requests_set_updated_at on coverage_requests;
create trigger coverage_requests_set_updated_at before update on coverage_requests for each row execute procedure set_updated_at();
drop trigger if exists opportunities_set_updated_at on opportunities;
create trigger opportunities_set_updated_at before update on opportunities for each row execute procedure set_updated_at();

-- ---------- RLS -----------------------------------------------------------
alter table profiles enable row level security;
alter table payrolls enable row level security;
alter table employee_documents enable row level security;
alter table employee_requests enable row level security;
alter table absences enable row level security;
alter table coverage_requests enable row level security;
alter table opportunities enable row level security;

-- El CRM comercial pasa a ser solo para administradores.
drop policy if exists "authenticated_select_companies" on companies;
drop policy if exists "authenticated_insert_companies" on companies;
drop policy if exists "authenticated_update_companies" on companies;
drop policy if exists "authenticated_delete_companies" on companies;
drop policy if exists "authenticated_select_contacts" on contacts;
drop policy if exists "authenticated_insert_contacts" on contacts;
drop policy if exists "authenticated_update_contacts" on contacts;
drop policy if exists "authenticated_delete_contacts" on contacts;
drop policy if exists "authenticated_select_requests" on requests;
drop policy if exists "authenticated_insert_requests" on requests;
drop policy if exists "authenticated_update_requests" on requests;
drop policy if exists "authenticated_delete_requests" on requests;

drop policy if exists "admin_all_companies" on companies;
drop policy if exists "admin_all_contacts" on contacts;
drop policy if exists "admin_all_requests" on requests;
drop policy if exists "admin_all_opportunities" on opportunities;
drop policy if exists "profiles_select_self_or_admin" on profiles;
drop policy if exists "profiles_admin_update" on profiles;
drop policy if exists "payroll_select_self_or_admin" on payrolls;
drop policy if exists "payroll_admin_write" on payrolls;
drop policy if exists "documents_select_self_or_admin" on employee_documents;
drop policy if exists "documents_admin_write" on employee_documents;
drop policy if exists "employee_requests_select" on employee_requests;
drop policy if exists "employee_requests_insert_own" on employee_requests;
drop policy if exists "employee_requests_admin_update" on employee_requests;
drop policy if exists "absences_select" on absences;
drop policy if exists "absences_insert_own" on absences;
drop policy if exists "absences_admin_update" on absences;
drop policy if exists "coverage_select_participants_or_admin" on coverage_requests;
drop policy if exists "coverage_insert_own" on coverage_requests;

create policy "admin_all_companies" on companies for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin_all_contacts" on contacts for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin_all_requests" on requests for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin_all_opportunities" on opportunities for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Perfil propio visible para empleado; admins ven todos. Las actualizaciones
-- se realizan con acciones server-side que verifican la identidad/rol.
create policy "profiles_select_self_or_admin" on profiles for select to authenticated
using (id = auth.uid() or public.is_admin());
create policy "profiles_admin_update" on profiles for update to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "payroll_select_self_or_admin" on payrolls for select to authenticated
using (employee_id = auth.uid() or public.is_admin());
create policy "payroll_admin_write" on payrolls for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "documents_select_self_or_admin" on employee_documents for select to authenticated
using (employee_id = auth.uid() or public.is_admin());
create policy "documents_admin_write" on employee_documents for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "employee_requests_select" on employee_requests for select to authenticated
using (requester_id = auth.uid() or public.is_admin());
create policy "employee_requests_insert_own" on employee_requests for insert to authenticated
with check (requester_id = auth.uid());
create policy "employee_requests_admin_update" on employee_requests for update to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "absences_select" on absences for select to authenticated
using (employee_id = auth.uid() or public.is_admin());
create policy "absences_insert_own" on absences for insert to authenticated
with check (employee_id = auth.uid());
create policy "absences_admin_update" on absences for update to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy "coverage_select_participants_or_admin" on coverage_requests for select to authenticated
using (requester_id = auth.uid() or requested_cover_user_id = auth.uid() or public.is_admin());
create policy "coverage_insert_own" on coverage_requests for insert to authenticated
with check (requester_id = auth.uid());


-- ---------- STORAGE PRIVADO PARA RRHH ------------------------------------
alter table payrolls add column if not exists storage_path text;
alter table employee_documents add column if not exists storage_path text;

insert into storage.buckets (id, name, public)
values ('employee-documents', 'employee-documents', false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('payslips', 'payslips', false)
on conflict (id) do nothing;

-- No se conceden policies directas sobre storage.objects a empleados.
-- Las subidas y URLs firmadas se generan server-side tras verificar identidad/rol.

-- Conservar el histórico si se elimina un contacto: la solicitud vuelve a
-- quedar como lead independiente en lugar de borrarse en cascada.
alter table requests drop constraint if exists requests_contact_id_fkey;
alter table requests
  add constraint requests_contact_id_fkey
  foreign key (contact_id) references contacts(id) on delete set null;
