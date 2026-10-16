-- =========================================================
-- Tecnovia CRM v2.2
-- Oportunidades nacidas de solicitudes + valor base 500 €
-- =========================================================

-- 1) El valor por defecto de una oportunidad pasa a ser 500 €.
alter table opportunities
  alter column value set default 500;

-- Las oportunidades ya vinculadas a solicitudes que tengan valor 0
-- reciben el nuevo importe base.
update opportunities
set value = 500,
    updated_at = now()
where request_id is not null
  and coalesce(value, 0) = 0;

-- 2) Garantizar una única oportunidad por solicitud.
-- Si por versiones anteriores hubiera duplicados vinculados a la misma
-- solicitud, se conserva la oportunidad más antigua y se eliminan las demás.
with ranked as (
  select
    id,
    row_number() over (
      partition by request_id
      order by created_at asc, id asc
    ) as rn
  from opportunities
  where request_id is not null
)
delete from opportunities o
using ranked r
where o.id = r.id
  and r.rn > 1;

create unique index if not exists opportunities_request_id_unique
  on opportunities(request_id)
  where request_id is not null;

-- 3) Crear una oportunidad de 500 € para todas las solicitudes históricas
-- que todavía no tengan una asociada.
insert into opportunities (
  title,
  contact_id,
  company_id,
  request_id,
  owner_id,
  stage,
  value,
  currency,
  probability,
  notes,
  position,
  created_at,
  updated_at
)
select
  r.subject,
  r.contact_id,
  r.company_id,
  r.id,
  null,
  'NEW',
  500,
  'EUR',
  10,
  null,
  0,
  r.created_at,
  now()
from requests r
where not exists (
  select 1
  from opportunities o
  where o.request_id = r.id
);

-- 4) Toda nueva solicitud crea automáticamente su oportunidad.
create or replace function public.create_opportunity_from_request()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  insert into public.opportunities (
    title,
    contact_id,
    company_id,
    request_id,
    owner_id,
    stage,
    value,
    currency,
    probability,
    notes,
    position,
    created_at,
    updated_at
  ) values (
    new.subject,
    new.contact_id,
    new.company_id,
    new.id,
    null,
    'NEW',
    500,
    'EUR',
    10,
    null,
    0,
    new.created_at,
    now()
  )
  on conflict (request_id) where request_id is not null do nothing;

  return new;
end;
$$;

drop trigger if exists requests_create_opportunity on requests;
create trigger requests_create_opportunity
after insert on requests
for each row
execute function public.create_opportunity_from_request();

-- 5) Si posteriormente el administrador vincula la solicitud a un contacto
-- o empresa, la oportunidad se mantiene sincronizada automáticamente.
create or replace function public.sync_opportunity_from_request()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  update public.opportunities
  set
    title = new.subject,
    contact_id = new.contact_id,
    company_id = new.company_id,
    updated_at = now()
  where request_id = new.id;

  return new;
end;
$$;

drop trigger if exists requests_sync_opportunity on requests;
create trigger requests_sync_opportunity
after update of subject, contact_id, company_id on requests
for each row
execute function public.sync_opportunity_from_request();
