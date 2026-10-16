# Tecnovia CRM v2.3 — Recuperación de oportunidades + RRHH

## 1. Oportunidades eliminadas

- La migración `0005_hr_and_opportunity_recovery.sql` vuelve a crear una oportunidad de **500 €** para cada solicitud que actualmente se haya quedado sin oportunidad.
- En **Solicitudes web** aparece una nueva columna **Oportunidad**.
- Si una solicitud no está en el pipeline, aparece el botón **Restaurar**.
- En la ficha de la solicitud también aparece una tarjeta visible para **Restaurar oportunidad**.
- El botón eliminar del Kanban elimina únicamente la oportunidad y conserva la solicitud. El mensaje de confirmación lo explica y la oportunidad puede recuperarse después.

## 2. Ficha de trabajador

- Alta de usuario con nombre, apellidos, email, rol, puesto, departamento y **foto**.
- La foto también puede cambiarse desde la ficha del trabajador.

## 3. Horarios

Nueva sección **Horarios**:

- Fichar entrada.
- Fichar salida.
- Historial reciente.
- Los administradores pueden consultar los fichajes del equipo.
- Enlace directo al calendario para pedir vacaciones/permisos.

## 4. Check de inicio

Nueva sección **Check de inicio** con tareas iniciales:

- Entregar portátil.
- Crear correo corporativo.
- Configurar accesos.
- Presentación al equipo.
- Revisar documentación inicial.

Los nuevos empleados reciben automáticamente el checklist.

## 5. Procesos de admisión

Nueva sección **Admisiones**:

- Crear candidatura.
- Subir CV en PDF.
- Estados: Nuevo, Entrevista, Oferta, Contratado y Descartado.
- Al pulsar **Contratar** se crea el usuario de Supabase Auth, su ficha de empleado y sus tareas de incorporación.

## 6. Evaluaciones

Nueva sección **Evaluaciones**:

- Puntuación de 1 a 5.
- Comentario.
- Año y trimestre.
- Los administradores ven todas las evaluaciones.
- Cada empleado ve únicamente sus evaluaciones.

## 7. Nóminas y firma

- El administrador continúa subiendo la nómina en PDF.
- El empleado puede pulsar **Firmar recepción** desde `Mis nóminas`.
- Se guarda nombre, usuario y fecha/hora de firma.

> Esta firma es un registro interno de recepción/aceptación. No sustituye a una firma electrónica cualificada cuando legalmente se requiera una.

## Instalación

Si ya ejecutaste las migraciones `0001` a `0004`, ejecuta únicamente:

`supabase/migrations/0005_hr_and_opportunity_recovery.sql`

Después:

```bash
npm install
npm run dev
```

El proyecto ha sido comprobado con:

```bash
npx tsc --noEmit
```
