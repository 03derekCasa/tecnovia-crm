-- =========================================================
-- Tecnovia CRM v2.1
-- Ajuste del flujo de coberturas.
-- Antes: la persona ausente elegía a quién pedir cobertura.
-- Ahora: otro compañero se ofrece voluntariamente y la persona ausente
-- acepta o rechaza la oferta.
-- =========================================================

-- Convierte únicamente registros creados con el flujo anterior:
-- requester_id coincidía con el empleado de la ausencia.
update coverage_requests cr
set
  requester_id = cr.requested_cover_user_id,
  requested_cover_user_id = cr.requester_id,
  updated_at = now()
from absences a
where cr.absence_id = a.id
  and cr.requester_id = a.employee_id
  and cr.requested_cover_user_id <> a.employee_id;

create index if not exists coverage_absence_requester_idx
  on coverage_requests(absence_id, requester_id, status);
