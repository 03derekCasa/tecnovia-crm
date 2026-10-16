# Tecnovia CRM v2.1 — correcciones UX

## Calendario

- El formulario de ausencia se limpia después de un envío correcto.
- Se muestra confirmación o error dentro del formulario.
- El empleado ausente ya no selecciona quién le cubre.
- Otros compañeros ven ausencias del equipo y pueden ofrecerse voluntariamente.
- La persona ausente acepta o rechaza las ofertas recibidas.
- Al aceptar una oferta se rechazan automáticamente las demás ofertas pendientes de esa ausencia.
- La migración `0003_coverage_workflow.sql` adapta coberturas antiguas al nuevo sentido.

## Oportunidades

- El formulario se bloquea mientras crea para evitar dobles clics/duplicados.
- Tras crear, el formulario se limpia y aparece confirmación.
- Se refresca la ruta inmediatamente.
- El Kanban sincroniza su estado local con los nuevos datos del servidor, corrigiendo el problema por el que subía el total pero no aparecía la tarjeta.
- Cada oportunidad tiene botón de eliminar con confirmación.
- La eliminación es optimista: desaparece de la UI inmediatamente y se restaura si la API falla.

## Validación

Se ha ejecutado:

```text
npx tsc --noEmit
```

sin errores TypeScript.
