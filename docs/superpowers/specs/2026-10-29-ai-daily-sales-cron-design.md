# AI daily sales agent, Tramo 2 (daily automation) - design

Source: `Objetivos Agente IA.md` sections 26-29. Builds on Tramo 1 (`2026-10-29-ai-daily-sales-agent-design.md`).

## Goal

Every weekday morning the CRM generates the daily briefing on its own through a protected endpoint, without duplicating it,
without breaking anything when it fails, and leaving the last valid briefing visible.

## Decisions (agreed with Derek)

- Vercel Cron, schedule `0 7 * * 1-5` (UTC): weekdays, 08:00-08:59 Madrid in winter, 09:00-09:59 in summer (Hobby runs any
  minute of the hour). Vercel calls the path with `GET` and `Authorization: Bearer <CRON_SECRET>`; it does not retry and may
  rarely deliver twice.
- The cron has no user session, so it reads and writes with the existing server-only admin client
  (`SUPABASE_SERVICE_ROLE_KEY`, `lib/supabase/admin.ts`) and only inside the cron route. The model never sees any key; the
  manual button keeps using the ADMIN's RLS session.
- Idempotency policy: the cron never overwrites. If today's (Madrid) briefing already exists, manual or automatic, it returns
  200 `{ skipped: true }` and calls no model. The manual "Actualizar briefing" still replaces today's row (Tramo 1). The
  DB lock (`start_ai_agent_run`) still blocks concurrent runs, so a duplicate delivery racing the first gets 409.
- Failures (section 28) are logged in `ai_agent_runs` as in Tramo 1; the dashboard already shows the last valid briefing with
  "Último briefing generado ..." and the failed-run notice. No retry loop.
- Runs record `metadata.trigger` = `manual` | `cron`.

## Database (migration `0012_ai_cron_system_access.sql`)

- `public.is_service_role() returns boolean`: `coalesce(auth.role() = 'service_role', false)`; stable, `search_path = public`.
- `sales_report(p_months)` is recreated identical to 0008 except: the gate accepts `can_sell() or is_service_role()`, and the
  service role sees everything (`v_all` and `v_admin` true). Only the gate and these two flags change.
- `start_ai_agent_run`, `finish_ai_agent_run`, `save_ai_daily_sales_briefing` are recreated with the check
  `is_admin() or is_service_role()`; with the service role `triggered_by` / `generated_by` are null. Execute granted to
  `service_role` as well as `authenticated`.
- Test stub: `auth.role()` in `tests/db/supabase-stub.sql` reads the `request.jwt.claim.role` claim first (as Supabase does),
  so tests can act as the service role.

## Code

- `lib/services/sales/reports.ts`: split the data access from the permission gate. `fetchSalesReport(supabase)` and
  `fetchAttentionItems(supabase, permissions, limit)` do the queries; `getSalesReport()` / `getAttentionItems()` keep their
  signatures and call them after `requireSalesPermission()`. No duplicated query code.
- `lib/ai/tools/sales-context.ts`: `loadDailySalesContext(supabase, permissions)`; every query uses the passed client.
- `lib/services/ai/agent-store.ts`: `createAgentStore(supabase)`; plus `hasBriefingFor(date)` used by the cron.
- `lib/services/ai/run-daily-sales.ts` (new, server-only): `runDailySalesWith({ supabase, permissions, trigger, config })`
  builds `AgentDeps` once for both routes (prompt, store, context loader, `callModel`) and returns the `AgentResult`.
  `AgentDeps` gains `trigger`, stored in run metadata.
- Manual route: unchanged behaviour, now calls the runner with the session client and the ADMIN's permissions.
- `app/api/cron/daily-sales-agent/route.ts` (new): `GET` and `POST` share one handler; `runtime = "nodejs"`,
  `maxDuration = 60`, `dynamic = "force-dynamic"`.
  - `CRON_SECRET` unset: 503 `{ error: "CRON_SECRET no configurado" }`. Header not exactly `Bearer <secret>`
    (constant-time compare): 401 `{ error: "No autorizado" }`. Nothing is read before this check.
  - AI disabled or misconfigured: 503 with the config message.
  - Today's briefing exists: 200 `{ skipped: true, briefingDate }`.
  - Otherwise run with the admin client and `SYSTEM_PERMISSIONS` (all flags true); same status mapping as the manual route.
  - Responses never include secrets or model output.
- `vercel.json` (new): `{ "crons": [{ "path": "/api/cron/daily-sales-agent", "schedule": "0 7 * * 1-5" }] }`.
- `/api/*` is not covered by the auth middleware, so the cron is not redirected.

## Configuration

New server-only env var `CRON_SECRET` (random, at least 16 characters, set in Vercel). `SUPABASE_SERVICE_ROLE_KEY` already
exists. Documented in README and `AI_DAILY_SALES_AGENT.md`.

## Testing

- DB: service role can run `sales_report` (sees all invoices) and the three AI RPCs with null `triggered_by`; anon still
  cannot; an EMPLOYEE still cannot; existing sales tests unchanged.
- Unit: cron auth helper (missing secret, wrong header, wrong scheme, correct), skip when today's briefing exists, run path
  with fakes, `trigger` stored in metadata; reports split keeps `getAttentionItems` behaviour (existing dashboard tests).
- Browser/curl (controller): manual button still works; cron endpoint 401 without the header, 200 run with it, 200 skipped
  on a second call the same day.
- `npx tsc --noEmit`, `npm test`, `npm run build`.

## Out of scope

Configuración -> IA screen, memory (Tramo 3), tools (Tramo 4), per-seller briefings, external alerting on failure.
