# Tecnovia CRM v2.3.1 — reparación Horarios / Check de inicio

## Problema corregido

`/attendance` y `/onboarding` podían terminar en `Application error: a server-side exception has occurred`.

Había dos causas posibles:

1. Las tablas nuevas de RRHH aún no existían o PostgREST todavía no las tenía en su schema cache.
2. El embed automático `onboarding_tasks -> profiles` era ambiguo porque `onboarding_tasks` tiene dos claves foráneas hacia `profiles`: `employee_id` y `completed_by`.

## Cambios

- Las páginas ya no se caen si falta el esquema. Muestran un aviso con la migración que hay que ejecutar.
- Horarios y onboarding cargan los perfiles por separado y los unen en servidor, evitando relaciones ambiguas de PostgREST.
- Las consultas de RRHH se realizan con el cliente de servidor tras comprobar el usuario/rol, manteniendo el filtrado de empleado frente a administrador.
- Se añade `0006_hr_runtime_repair.sql`, que se puede ejecutar tanto si `0005` se ejecutó completa como si se quedó a medias.
- La migración fuerza `notify pgrst, 'reload schema'` para refrescar el schema cache.

## Instalación

Ejecuta en Supabase > SQL Editor:

`supabase/migrations/0006_hr_runtime_repair.sql`

Después reinicia Next.js (`Ctrl+C` y `npm run dev`) y recarga el navegador con `Ctrl+F5`.
