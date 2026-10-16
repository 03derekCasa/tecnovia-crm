-- =========================================================
-- Tecnovia CRM v2.3.1
-- Reparación segura de módulos RRHH + refresco de PostgREST
-- Puede ejecutarse aunque 0005 ya se haya aplicado.
-- =========================================================

-- 1) Recuperar solicitudes que no tengan oportunidad.
insert into public.opportunities (
  title, contact_id, company_id, request_id, owner_id, stage,
  value, currency, probability, notes, position, created_at, updated_at
)
select
  r.subject, r.contact_id, r.company_id, r.id, null, 'NEW',
  500, 'EUR', 10, null, 0, r.created_at, now()
from public.requests r
where not exists (
  select 1 from public.opportunities o where o.request_id = r.id
);

-- 2) Horarios / fichajes.
create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles(id) on delete cascade,
  work_date date not null default current_date,
  clock_in timestamptz not null default now(),
  clock_out timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(employee_id, work_date)
);
create index if not exists attendance_employee_date_idx on public.attendance_records(employee_id, work_date desc);
drop trigger if exists attendance_set_updated_at on public.attendance_records;
create trigger attendance_set_updated_at before update on public.attendance_records
for each row execute procedure public.set_updated_at();

-- 3) Checklist de inicio.
create table if not exists public.onboarding_tasks (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  description text,
  category text not null default 'GENERAL',
  due_date date,
  status text not null default 'PENDING' check (status in ('PENDING','DONE')),
  completed_at timestamptz,
  completed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists onboarding_employee_idx on public.onboarding_tasks(employee_id, status, created_at);
drop trigger if exists onboarding_set_updated_at on public.onboarding_tasks;
create trigger onboarding_set_updated_at before update on public.onboarding_tasks
for each row execute procedure public.set_updated_at();

insert into public.onboarding_tasks(employee_id, title, description, category)
select p.id, task.title, task.description, task.category
from public.profiles p
cross join (values
  ('Entregar portátil', 'Preparar y entregar el equipo de trabajo.', 'EQUIPMENT'),
  ('Crear correo corporativo', 'Comprobar que el correo corporativo está creado y accesible.', 'ACCESS'),
  ('Configurar accesos', 'Dar de alta las cuentas, permisos y herramientas necesarias.', 'ACCESS'),
  ('Presentación al equipo', 'Presentar al trabajador y explicar canales y responsables.', 'PEOPLE'),
  ('Revisar documentación inicial', 'Confirmar lectura de políticas y documentos de incorporación.', 'DOCUMENTS')
) as task(title, description, category)
where not exists (
  select 1 from public.onboarding_tasks ot where ot.employee_id = p.id
);

-- 4) Admisiones.
create table if not exists public.candidates (
  id uuid primary key default gen_random_uuid(),
  first_name text not null,
  last_name text,
  email text not null,
  phone text,
  job_title text,
  department text,
  status text not null default 'NEW' check (status in ('NEW','INTERVIEW','OFFER','HIRED','REJECTED')),
  cv_file_name text,
  cv_storage_path text,
  notes text,
  hired_user_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists candidates_status_idx on public.candidates(status, created_at desc);
drop trigger if exists candidates_set_updated_at on public.candidates;
create trigger candidates_set_updated_at before update on public.candidates
for each row execute procedure public.set_updated_at();

-- 5) Evaluaciones.
create table if not exists public.performance_reviews (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles(id) on delete cascade,
  reviewer_id uuid references public.profiles(id) on delete set null,
  period_year int not null check (period_year between 2000 and 2200),
  quarter int not null check (quarter between 1 and 4),
  score int not null check (score between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(employee_id, period_year, quarter)
);
create index if not exists performance_reviews_employee_idx on public.performance_reviews(employee_id, period_year desc, quarter desc);
drop trigger if exists performance_reviews_set_updated_at on public.performance_reviews;
create trigger performance_reviews_set_updated_at before update on public.performance_reviews
for each row execute procedure public.set_updated_at();

-- 6) Firma de nóminas.
alter table public.payrolls add column if not exists signed_at timestamptz;
alter table public.payrolls add column if not exists signed_by uuid references public.profiles(id) on delete set null;
alter table public.payrolls add column if not exists signature_name text;

-- 7) Storage necesario para los módulos añadidos.
insert into storage.buckets (id, name, public)
values ('candidate-cvs', 'candidate-cvs', false)
on conflict (id) do nothing;
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

-- 8) RLS. Las mutaciones sensibles de la app se validan también en servidor.
alter table public.attendance_records enable row level security;
alter table public.onboarding_tasks enable row level security;
alter table public.candidates enable row level security;
alter table public.performance_reviews enable row level security;

drop policy if exists "attendance_select_self_or_admin" on public.attendance_records;
create policy "attendance_select_self_or_admin" on public.attendance_records for select to authenticated
using (employee_id = auth.uid() or public.is_admin());

drop policy if exists "onboarding_select_self_or_admin" on public.onboarding_tasks;
create policy "onboarding_select_self_or_admin" on public.onboarding_tasks for select to authenticated
using (employee_id = auth.uid() or public.is_admin());

drop policy if exists "candidates_admin_all" on public.candidates;
create policy "candidates_admin_all" on public.candidates for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "reviews_select_self_or_admin" on public.performance_reviews;
create policy "reviews_select_self_or_admin" on public.performance_reviews for select to authenticated
using (employee_id = auth.uid() or public.is_admin());

-- Fuerza a PostgREST/Supabase a recargar las relaciones y tablas nuevas.
notify pgrst, 'reload schema';
