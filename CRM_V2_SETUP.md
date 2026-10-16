# Tecnovia CRM v2 — puesta en marcha

Esta versión amplía el CRM con pipeline Kanban y un portal interno de empleados.

## 1. Antes de actualizar

Haz una copia de seguridad de tu proyecto Supabase si ya contiene datos reales.

La migración `0001_init.sql` sigue siendo la base inicial. Si tu proyecto ya la tiene aplicada, **no vuelvas a ejecutarla**.

## 2. Ejecuta la nueva migración

En Supabase → **SQL Editor** abre y ejecuta:

```text
supabase/migrations/0002_people_sales.sql
```

La migración:

- crea perfiles y roles `ADMIN` / `EMPLOYEE`;
- convierte los usuarios Auth existentes en `ADMIN` para no perder el acceso actual;
- hace que los usuarios nuevos tengan perfil `EMPLOYEE` por defecto;
- añade nóminas, documentos, solicitudes internas, ausencias y coberturas;
- añade oportunidades comerciales y etapas Kanban;
- crea buckets privados `employee-documents` y `payslips`;
- hace `requests.contact_id` opcional;
- guarda en cada solicitud web los datos originales del lead;
- cambia el borrado de contactos para conservar el histórico de solicitudes;
- configura RLS para separar el CRM administrativo del portal de empleado.

## 3. Solicitudes de la landing

El endpoint sigue siendo:

```text
POST /api/public/requests
```

Pero ahora **NO crea contactos ni empresas automáticamente**.

La solicitud guarda:

- nombre y apellidos del lead;
- email y teléfono;
- empresa indicada;
- asunto y mensaje.

Desde `Solicitudes web` el administrador puede decidir:

1. **Añadir a contactos** — reutiliza un contacto con el mismo email o crea uno nuevo.
2. **Vincular contacto existente** — selecciona manualmente un contacto.
3. **Convertir en oportunidad** — crea una tarjeta en el Kanban.

## 4. Roles

### ADMIN

Puede usar:

- Resumen
- Contactos
- Empresas
- Solicitudes web
- Oportunidades / Kanban
- Equipo
- Nóminas de todo el equipo
- Solicitudes internas de empleados
- Calendario y aprobación de ausencias
- Configuración

### EMPLOYEE

Puede usar:

- Resumen personal
- Mis datos
- Mis documentos
- Mis nóminas
- Mis solicitudes internas
- Ausencias y coberturas
- Configuración

Los empleados no pueden acceder al CRM comercial ni a las nóminas/documentos de otros usuarios.

## 5. Crear usuarios

Con una cuenta `ADMIN`, abre:

```text
Equipo → Crear usuario
```

Puedes seleccionar `Empleado` o `Administrador` y establecer una contraseña inicial.

## 6. Documentos y nóminas

Los administradores pueden subir archivos desde la ficha de cada empleado o gestionar las nóminas desde `Nóminas`.

Los archivos se guardan en buckets privados de Supabase Storage. El empleado recibe una URL firmada temporal al consultar su portal, por lo que los archivos no son públicos.

## 7. Ausencias y cobertura

Un empleado solicita su ausencia sin elegir a ningún compañero. La ausencia aparece en el calendario del equipo y otro empleado puede ofrecerse voluntariamente para cubrirla.

La persona que estará ausente recibe la oferta y puede aceptarla o rechazarla. Si acepta una, las demás ofertas pendientes para esa misma ausencia se cierran automáticamente. El administrador sigue aprobando o rechazando la ausencia desde el calendario.

Después de enviar una solicitud, el formulario se limpia automáticamente y muestra una confirmación.

## 8. Pipeline comercial

`Oportunidades` incluye un Kanban con las etapas:

```text
Nueva → Cualificada → Propuesta → Ganada / Perdida
```

Las tarjetas pueden moverse con drag & drop. Cada columna muestra número de oportunidades y valor económico esperado.

Al crear una oportunidad el formulario se bloquea mientras guarda, se limpia al terminar, muestra un mensaje de confirmación y refresca el Kanban para que la nueva tarjeta aparezca inmediatamente. Cada tarjeta incluye además un botón de eliminar con confirmación.

## 8.1 Migración v2.1

Si ya ejecutaste `0002_people_sales.sql`, ejecuta también:

```text
supabase/migrations/0003_coverage_workflow.sql
```

Esta migración adapta las coberturas existentes al nuevo modelo voluntario. Solo invierte los registros antiguos en los que la persona ausente figuraba como solicitante.

## 9. Desarrollo local

```powershell
npm install
npm run dev
```

CRM:

```text
http://localhost:3000
```

La landing puede seguir ejecutándose con Live Server en `http://127.0.0.1:5500`.

## 10. Comprobación realizada

El proyecto ha pasado:

```text
npx tsc --noEmit
```

En el entorno donde se preparó esta versión no fue posible completar `next build` porque no estaba disponible el binario SWC de Linux. Esto no es un error TypeScript del proyecto; ejecuta `npm run build` en tu ordenador después de `npm install`.
