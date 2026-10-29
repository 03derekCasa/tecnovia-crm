> **CRM v2 / RRHH / Pipeline:** antes de arrancar esta versión revisa [`CRM_V2_SETUP.md`](./CRM_V2_SETUP.md) y ejecuta `supabase/migrations/0002_people_sales.sql` en Supabase.

# CRM

CRM privado (contactos, empresas, solicitudes) + página pública de contacto, sobre Next.js 16 (App Router) + Supabase.

## Arquitectura

- **`/dashboard`, `/contacts`, `/companies`, `/requests`, `/settings`** → protegidas por `proxy.ts` (requieren sesión Supabase Auth).
- **`/contact`** → página pública, sin autenticación.
- **`POST /api/public/requests`** → único punto de escritura para el público. Valida con Zod, aplica rate limiting + honeypot, y ejecuta la lógica de matching (`lib/services/leadIntake.ts`) usando la **service role key**, exclusivamente en servidor.
- **RLS**: `companies`, `contacts`, `requests` solo son accesibles para el rol `authenticated`. El rol `anon` no tiene ninguna policy, por lo que Supabase deniega el acceso directo desde el navegador público.

## 1. Crear el proyecto en Supabase

1. Crea un proyecto en https://supabase.com.
2. Ve a **Authentication → Providers** y asegúrate de que Email está habilitado.
3. Ve a **Authentication → Users** y crea manualmente el/los usuario(s) internos del CRM (o usa `supabase.auth.admin.createUser` desde el SQL editor / CLI).
4. Ve a **Project Settings → API** y copia:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public key` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role key` → `SUPABASE_SERVICE_ROLE_KEY` (¡secreta, solo servidor!)

## 2. Aplicar las migraciones

Con la Supabase CLI:

```bash
supabase link --project-ref <tu-project-ref>
supabase db push
```

O bien, pega el contenido de `supabase/migrations/0001_init.sql` directamente en el **SQL Editor** del dashboard de Supabase y ejecútalo.

## 3. Variables de entorno

```bash
cp .env.example .env.local
```

Rellena `.env.local` con los 3 valores obtenidos en el paso 1. **Nunca** añadas el prefijo `NEXT_PUBLIC_` a `SUPABASE_SERVICE_ROLE_KEY`.

## 4. Desarrollo local

```bash
npm install
npm run dev
```

- CRM: http://localhost:3000/login
- Formulario público: http://localhost:3000/contact

## 5. Producción

```bash
npm run build
npm start
```

Despliega en Vercel (recomendado) configurando las mismas 3 variables de entorno en el proyecto de Vercel. `SUPABASE_SERVICE_ROLE_KEY` debe marcarse como variable **solo de servidor** (no se expone al bundle del navegador porque ningún archivo cliente la importa; `lib/supabase/admin.ts` usa `import "server-only"` para reforzarlo en build time).

## Página pública (`/contact`)

La landing de Tecnovia que me pasaste (`index.html` + `style.css`) está integrada en `app/contact/`:

- `app/contact/page.tsx` — todo el HTML convertido a JSX (menú móvil con `useState`, formulario con `react-hook-form` + `zod`).
- `app/contact/tecnovia.css` — tu `style.css` original, con unos pocos estilos añadidos al final (`.form-alert`, `.field-error`, `.visually-hidden`) para los estados de envío y el honeypot.
- `app/contact/layout.tsx` — define el `<title>`/meta description de esta ruta (necesario porque `page.tsx` es un client component).

**Pendiente de tu parte:** sube `Logo.png` y `logoletras.png` a la carpeta `public/` del proyecto (mismos nombres que usa el HTML) — no venían en los archivos que me pasaste.

**Cambios respecto a tu HTML original:**
- El formulario solo tenía nombre, apellidos, correo y mensaje (sin "asunto"), así que al enviar se rellena automáticamente `subject: "Solicitud de presupuesto - Web de Tecnovia"`. Si prefieres un campo de asunto visible o capturar también teléfono/empresa, es un cambio pequeño en `page.tsx` + el objeto que se envía a `/api/public/requests`.
- Añadido un campo honeypot invisible (`website`) para el filtro anti-spam del backend.
- El formulario ahora muestra estados de error/éxito y loading (`isSubmitting`) usando el mismo lenguaje visual del diseño.
- Como esta página comparte el `app/layout.tsx` raíz del proyecto (que carga Tailwind), puede haber algún conflicto menor de color/tipografía heredado del `<body>`; si quieres la web 100% aislada de Tailwind lo ideal es moverla a un proyecto Next.js aparte o a un route group con su propio root layout.

## Flujo de datos del formulario público

1. Usuario rellena `/contact` → `POST /api/public/requests`.
2. El servidor normaliza el email (`trim` + `lowercase`).
3. Busca un contacto existente por `normalized_email`:
   - Si existe → lo reutiliza (nunca duplica).
   - Si no existe → lo crea.
4. Si se indicó empresa, busca por `normalized_name`:
   - Si existe → la reutiliza y asocia el contacto (si no tenía empresa ya).
   - Si no existe → la crea.
5. Crea una `request` enlazada al `contact_id` (y `company_id` si aplica).

## Estructura de carpetas

Ver el árbol completo en la respuesta del análisis previo a la implementación; resumen:

```
app/(crm)/...      → CRM protegido (dashboard, contacts, companies, requests)
app/contact/        → formulario público
app/api/public/     → endpoint seguro de intake de leads
lib/supabase/        → clientes browser/server/admin
lib/services/         → acceso a datos (una función por caso de uso)
lib/validations/       → esquemas Zod (frontend + backend)
supabase/migrations/    → SQL versionado (tablas, índices, RLS)
```

## Pendiente / siguientes pasos sugeridos

Este scaffold cubre el flujo completo end-to-end (auth, CRUD de lectura, ficha de empresa/contacto con relaciones, gestión de estado de solicitudes, y el endpoint público con la lógica de matching). Para llevarlo a "production-ready" al 100%, quedaría añadir:

- Formularios de creación/edición para empresas y contactos (`/companies/new`, `/contacts/new`, `/edit`) — la lectura y las relaciones ya están implementadas, falta cablear los `<form>` a Server Actions equivalentes al de `requests/[id]/actions.ts`.
- Eliminar con `ConfirmDialog` (el componente ya existe en `components/ui/confirm-dialog.tsx`) conectado a una Server Action de delete.
- Tests automatizados de los 8 escenarios de la sección 18 (recomendado: Vitest + un proyecto Supabase de test).
- Rate limiting persistente (Upstash Redis) si se despliega en múltiples instancias serverless.

## Sales module

Quotes, sales orders, invoices, payments, product catalog, customers, pending work and PDFs live under `/sales`. Architecture, tables, routes, statuses, permissions, decisions, known issues and the AI-agent analysis are in [`SALES_MODULE_CONTEXT.md`](./SALES_MODULE_CONTEXT.md).

It needs three migrations, run in this order in the Supabase SQL Editor after a backup:

1. `supabase/migrations/0008_sales_module.sql`
2. `supabase/migrations/0009_invoice_idempotency.sql` (re-run it if 0008 is ever re-run)
3. `supabase/migrations/0010_restore_request_opportunity_triggers.sql` (restores the request to opportunity triggers of 0004 that were missing in the live database)

Admins enable the module per user in `/team/[id]` under "Permisos de ventas". Tests: `npm test`.

## AI daily sales agent

An ADMIN can generate a daily sales briefing with an LLM (OpenRouter or Google AI Studio) from `/sales`; it is read-only and stored once per day. It needs migration `supabase/migrations/0011_ai_daily_sales_agent.sql` (run in the Supabase SQL Editor after a backup, same procedure as the sales migrations) and these server-only variables in `.env.local` (never `NEXT_PUBLIC_*`):

- `AI_ENABLED` (`true` to enable; anything else disables it)
- `AI_PROVIDER` (`openrouter`, the default, or `google`)
- `OPENROUTER_API_KEY` (required for `openrouter`) or `GEMINI_API_KEY` (required for `google`)
- `AI_MODEL` (default `openrouter/free`; required for `google`, a Gemini id from AI Studio)
- `AI_FALLBACK_MODEL` (optional)
- `AI_TIMEOUT_MS` (default `45000`)

A Vercel Cron Job (`vercel.json`) calls `GET /api/cron/daily-sales-agent` on weekdays at 07:00 UTC (08:00-08:59 Madrid in winter, 09:00-09:59 in summer on Hobby) and generates the briefing if today's does not exist yet. It needs migration `supabase/migrations/0012_ai_cron_system_access.sql` and one more server-only variable:

- `CRON_SECRET` (random, at least 16 characters; Vercel sends it as `Authorization: Bearer <CRON_SECRET>`). Add it in the Vercel project settings with the AI variables and redeploy.

Local test: `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/daily-sales-agent`.

The briefing also compares itself with the previous one ("Cambios desde el último briefing"). That needs migration `supabase/migrations/0013_ai_briefing_changes.sql`, applied after 0011 and 0012.
Apply 0013 before deploying this code; without the `changes` column the briefing page and card show no briefing.

The briefing can also propose actions (follow-up tasks, opportunity notes, customer email drafts) that an ADMIN approves or dismisses; nothing changes without approval and every decision is audited. That needs migration `supabase/migrations/0014_ai_agent_actions.sql`, applied after 0013 and before deploying this code (the briefing, pending and attention pages read its tables). See section 18 of `AI_DAILY_SALES_AGENT.md`.

Architecture, endpoint, errors, security and known limits are in [`AI_DAILY_SALES_AGENT.md`](./AI_DAILY_SALES_AGENT.md).
