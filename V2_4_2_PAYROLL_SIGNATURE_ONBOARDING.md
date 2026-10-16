# Tecnovia CRM v2.4.2

## Nóminas
- La edición de una nómina se abre ahora en un diálogo modal centrado y con scroll propio, por lo que ya no queda recortada por la tabla.
- Se corrige el buscador de empleados: la lupa tiene un espacio reservado y no tapa el nombre.
- Administración puede ver si una nómina está firmada y abrir la firma utilizada.

## Firma personal
- Cada usuario puede dibujar y guardar su firma desde `Mi espacio > Mis datos`.
- Las firmas se guardan en un bucket privado `signatures`.
- Al firmar una nómina se crea una copia de la firma usada en ese momento, para conservar el histórico aunque el usuario cambie su firma posteriormente.
- Si un empleado no tiene firma guardada, `Mis nóminas` le dirige a configurarla antes de firmar.

## Check de inicio
- Un empleado solo ve su propio checklist.
- Un administrador ya no recibe todos los checklists en una lista interminable.
- Administración dispone de un buscador de empleados y carga únicamente el checklist de la persona seleccionada, con su porcentaje de progreso.

## Base de datos
Ejecutar únicamente la nueva migración después de las anteriores:

`supabase/migrations/0007_user_signatures_and_onboarding_filter.sql`
