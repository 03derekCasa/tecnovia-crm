# Tecnovia CRM v2.2 — Solicitudes y oportunidades

## Cambios principales

- Todas las **nuevas solicitudes web** crean automáticamente una oportunidad.
- Cada oportunidad empieza con un **valor base de 500 €**.
- La migración crea también oportunidades de 500 € para solicitudes históricas que todavía no tuvieran una.
- El alta manual de oportunidades se ha retirado de la pantalla de pipeline: el origen del pipeline son las solicitudes.
- Las oportunidades antiguas sin `request_id` se conservan en la base de datos, pero dejan de mostrarse en el Kanban.
- Al hacer clic en una tarjeta del Kanban se abre la **misma ficha detallada de la solicitud web**.
- Desde esa ficha se puede editar:
  - importe estimado,
  - probabilidad,
  - fecha estimada de cierre,
  - notas/apuntes específicos de la oportunidad.
- El drag & drop y el botón de eliminar continúan funcionando.
- Al vincular una solicitud con un contacto o una empresa, la oportunidad asociada se sincroniza automáticamente.

## Migración necesaria

Si ya ejecutaste `0001`, `0002` y `0003`, ejecuta **solo**:

`supabase/migrations/0004_request_opportunities.sql`

En Supabase:

1. SQL Editor
2. New query
3. Copia el contenido de `0004_request_opportunities.sql`
4. Run

La migración:

- cambia el valor por defecto de oportunidades a 500 €;
- elimina únicamente duplicados que estén vinculados a **la misma solicitud**, conservando el más antiguo;
- garantiza una sola oportunidad por solicitud;
- crea las oportunidades que falten para solicitudes existentes;
- instala triggers para crear y sincronizar oportunidades automáticamente.

## Prueba recomendada

1. Envía una solicitud desde la landing.
2. Entra en **Oportunidades**: debe aparecer inmediatamente con 500 €.
3. Arrastra la tarjeta a otra etapa.
4. Haz clic en la tarjeta: debe abrir la ficha completa de la solicitud.
5. Cambia el importe y añade una nota de oportunidad.
6. Guarda y vuelve al Kanban para comprobar el nuevo valor.
