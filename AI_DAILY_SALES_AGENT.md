# AI daily sales agent - context

Handover document for the daily sales briefing (Tramo 1, branch `feature/ai-daily-sales`; Tramo 2, the daily cron, branch `feature/ai-daily-sales-cron`; Tramo 3, memory of the previous briefing, branch `feature/ai-briefing-memory`; Tramo 4, actions with human approval, branch `feature/ai-agent-actions`).
It describes what exists in the code. When this file, the design spec
(`docs/superpowers/specs/2026-10-29-ai-daily-sales-agent-design.md`) and the code disagree, the code and migration 0011 win.
UI copy is Spanish (Spain); code, comments and docs are English.

An ADMIN presses "Generar briefing" in Ventas. The CRM reads its own sales data with fixed queries, computes every figure, sends
a small JSON context to a model through OpenRouter or Google AI Studio (Gemini), validates the JSON answer and stores one global briefing per Madrid business
day. The briefing itself is read-only: it never changes CRM records. Since Tramo 4 it can also propose actions, which only change
the CRM after an ADMIN approves them (section 18).

## 1. Architecture

```
ADMIN button (components/ai/generate-briefing-button.tsx)
  -> POST /api/ai/daily-sales/run                      app/api/ai/daily-sales/run/route.ts
       auth (401) -> ADMIN (403) -> readAiConfig (503)
  -> runDailySalesAgent(deps)                          lib/ai/daily-sales-agent.ts
       1. store.startRun()          rpc start_ai_agent_run('daily_sales')        (one RUNNING run at a time)
       2. loadContext()             lib/ai/tools/sales-context.ts + lib/ai/context.ts
       3. callModel(...)            lib/ai/services/llm.ts                (primary, optional fallback)
       4. parseModelJson + Zod      lib/ai/schemas.ts                            (optional single repair call)
       5. resolveRefs(...)          refs -> entity_type, entity_id, url
       6. store.saveBriefing(...)   rpc save_ai_daily_sales_briefing             (upsert + run SUCCEEDED, one transaction)
     on any failure: store.finishRun(FAILED)  rpc finish_ai_agent_run
```

Code layout:

```
supabase/migrations/0011_ai_daily_sales_agent.sql   tables, RLS, RPCs
lib/ai/config.ts            readAiConfig() (env vars), maskKey()
lib/ai/schemas.ts           Zod model output, types, parseModelJson, resolveRefs, formatZodIssues
lib/ai/context.ts           buildDailySalesContext(): pure, builds the context, metrics and refs
lib/ai/tools/sales-context.ts  loadDailySalesContext(): the read queries (server-only)
lib/ai/services/llm.ts  callModel(), ModelError
lib/ai/daily-sales-agent.ts    runDailySalesAgent(), statusFor(), loadSystemPrompt()
lib/ai/prompts/daily-sales-system.txt  system prompt (Spanish) with the output JSON shape
lib/ai/briefing-view.ts     display helpers (day labels, entity link labels)
lib/services/ai/agent-store.ts  AgentStore on top of the RPCs (session client)
lib/services/ai/briefings.ts    reads: overview, by date, last 7 days
components/ai/              briefing-card (dashboard), generate-briefing-button, priority-label
app/(crm)/sales/ai-briefing/page.tsx   full briefing page
tests/unit/ai-*.test.ts, tests/db/ai-daily-sales-agent.test.ts
```

`next.config.js` lists `./lib/ai/prompts/*.txt` in `outputFileTracingIncludes` for `/api/ai/daily-sales/run`, because the prompt is
read with `fs` at runtime and file tracing cannot detect it. The sidebar has a "Briefing IA" entry in the admin sales group
(`components/layout/sidebar.tsx`).

## 2. Environment variables

All are server-only. Never prefix them with `NEXT_PUBLIC_`. They are not in `.env.example`; add them to `.env.local` (and to the
Vercel project settings) by hand. Do not commit values. The cron also needs `CRON_SECRET` (section 16).

| Variable | Default | Meaning |
|---|---|---|
| `AI_ENABLED` | unset (off) | Must be exactly `true`, otherwise the endpoint answers 503 "El agente IA está desactivado." |
| `AI_PROVIDER` | `openrouter` | `openrouter` or `google`. Anything else: 503 "AI_PROVIDER no es válido." |
| `OPENROUTER_API_KEY` | none | Required when the provider is `openrouter`. Missing or blank: 503 "Falta configurar OPENROUTER_API_KEY." |
| `GEMINI_API_KEY` | none | Required when the provider is `google`. Missing or blank: 503 "Falta configurar GEMINI_API_KEY." |
| `AI_MODEL` | `openrouter/free` (openrouter); none (google) | Primary model. On `google` it is required (503 "Falta configurar AI_MODEL.") and must be a Gemini id as listed in AI Studio. Changing it switches model without code changes. |
| `AI_FALLBACK_MODEL` | none (optional) | Used once when the primary is unavailable or times out. Ignored when equal to `AI_MODEL`. |
| `AI_TIMEOUT_MS` | `45000` | Timeout of one model call. Clamped to 5000-55000; an invalid value falls back to the default. |

## 3. Model and fallback policy

- One OpenAI-compatible call, built per provider in `PROVIDER_REQUESTS` (`lib/ai/services/llm.ts`); timeout, error classes and
  key redaction are shared. The fallback model uses the same provider. Every body has `model`, `messages`, `temperature: 0.2`.
  - `openrouter`: `POST https://openrouter.ai/api/v1/chat/completions`, `Authorization: Bearer <key>`, `X-Title: Tecnovia CRM`,
    `response_format: { type: "json_object" }`, `max_completion_tokens: 4000`, `reasoning: { effort: "low", exclude: true }`
    (`"none"` is rejected by models with mandatory reasoning).
  - `google`: `POST https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`, `Authorization: Bearer <key>`,
    `max_tokens: 4000`, `reasoning_effort: "low"`. No `response_format`: Google's compatibility docs do not list `json_object`, so
    the Zod validation and the single repair call cover malformed JSON. Error bodies may be an array (`[{ "error": { ... } }]`).
- Error classes (`ModelError.kind`): `AUTH` (401, or 400 whose message mentions the API key, as Google answers for an invalid key), `UNAVAILABLE` (402, 403 = model restricted or guardrail, 404, 408, 429, 5xx, network failure), `TIMEOUT`,
  `BAD_RESPONSE` (other 4xx, non-JSON body, provider error body, non-text content). Missing, null or empty content is `UNAVAILABLE` (a reasoning model that spent the whole output cap returns `finish_reason: "length"` with empty content), so the fallback model can run. With `openrouter/free`, set `AI_FALLBACK_MODEL` to a concrete free non-reasoning model. Provider messages are redacted of the key.
- Max 3 model calls per run: primary, one fallback (only on `UNAVAILABLE` or `TIMEOUT`, only if `AI_FALLBACK_MODEL` is set; never on
  `AUTH`), one repair. No loops. When the fallback runs, the primary error (`<kind>: <message>`, key-redacted) is logged with `console.error` and stored as `metadata.primary_error`. The repair call reuses the model that answered the first call.
- Time budget: the run has `RUN_BUDGET_MS` = 50 s, counted from the start of the run, before the run row is created (the route allows
  `maxDuration = 60`). Each call's timeout is `min(AI_TIMEOUT_MS, remaining time)`. A call with less than 5 s left (`MIN_CALL_MS`)
  is skipped: as the primary or fallback it ends the run as `MODEL_FAILED`; as the repair it is skipped and the run ends
  `INVALID_JSON`.
- Tokens (`prompt_tokens`, `completion_tokens`, summed over the calls) and the model that answered (the `model` field of the
  response) are stored. Reasoning is not stored.

## 4. Context the model receives (tools / queries)

There is no tool calling: the context is built before the call with fixed read queries through
`createServerSupabaseClient()` (the ADMIN's session, RLS applies). Never `select *`, never email, phone, address or HR data.

| Source | What it reads |
|---|---|
| `getSalesReport()` (reused) | KPIs (invoiced this month, open quotes, orders to invoice, receivable, overdue, average ticket, conversion) and top 5 customers |
| `getAttentionItems(25)` (reused) | overdue/partial invoices, quotes expiring or expired, orders to invoice, opportunities without a quote, customers with pending documents |
| `loadSalesToday` | non-cancelled `invoices` with `issue_date` = today: count and total |
| `loadRecentPayments` | `payments` with `voided_at is null` in the last 7 days (today and the 6 before): count, total, top 5 by amount |
| `loadAcceptedQuotes` | `sales_quotes` accepted in the last 7 days: `count` and `total` over every row (like recent payments), plus the top 5 by total as `items` |
| `loadStaleOpportunities` | `opportunities` not WON/LOST with `updated_at` before the 7-day window, oldest 10, with `days_idle` |
| `loadLowStock` | active `products` with `track_stock` at or below `minimum_stock` (`isLowStock`), first 10 |

Dates use `madridToday()`. Every listed record carries a `ref` (`invoice:<uuid>`, `quote:<uuid>`, `order:<uuid>`,
`opportunity:<uuid>`, `product:<uuid>`, `customer:contact|company:<uuid>`). Attention opportunities use the ref `opportunity-request:<request_id>` (their `entity_id` is the request id, not an opportunity id).
The context also has `periods`, fixed Spanish labels for the window of each figure (today, current month, last 7 days, last 12 months). Lists are capped at 10 and the context also carries
`counts` with the full totals (accepted quotes: `count`, `total` and top `items`; stale opportunities: exact count). Totals are always computed in code, never by the model. An empty CRM gives a valid context (zeros and empty lists). The stored `metrics` are the system figures, never asked from
the model: `sales_today`, `sales_today_count`, `sales_month`, `pending_quotes`, `pending_quotes_value`, `pending_invoice_amount`,
`orders_to_invoice`, `unpaid_amount`, `overdue_amount`, `overdue_count`, `average_ticket`, `conversion_rate`.

## 5. Tables and RPCs (migration 0011)

- `ai_agent_runs`: `agent_name`, `triggered_by`, `status` (`RUNNING`, `SUCCEEDED`, `FAILED`), `model`, `input_tokens`,
  `output_tokens`, `duration_ms`, `error`, `metadata` (`attempts`, `fallback_used`, `repaired`, and `primary_error` when the fallback ran), `started_at`, `finished_at`.
  Partial unique index `(agent_name) where status = 'RUNNING'` allows one live run per agent.
- `ai_daily_sales_briefings`: `briefing_date`, `user_id` (null = global; reserved for per-seller briefings), `headline`, `summary`,
  `metrics`, `priorities`, `opportunities`, `wins`, `risks`, `raw_context`, `model`, `run_id`, `generated_by`, `generated_at`.
  Unique `(briefing_date, user_id) nulls not distinct`: regenerating the same day replaces today's row; earlier days are never
  touched and form the history.
- RLS: `select` for `is_admin()` only; no insert/update/delete policies.
- RPCs, all `security definer`, `set search_path = public`, `set statement_timeout = '5s'`, all check `is_admin()`, execute granted to
  `authenticated` only:
  - `start_ai_agent_run(p_agent)` returns the run id. Closes runs RUNNING for over 5 minutes as FAILED (`STALE`), then inserts a
    RUNNING run; a live one raises `P0001` "Ya se está generando un briefing".
  - `finish_ai_agent_run(p_run_id, p_status, p_model, p_input_tokens, p_output_tokens, p_error, p_metadata)`. Only a RUNNING run;
    status must be SUCCEEDED or FAILED; sets `finished_at` and `duration_ms`.
  - `save_ai_daily_sales_briefing(p_run_id, p_briefing jsonb)` returns the `briefing_date` (`sales_today()`). Upserts the global row
    and marks the run SUCCEEDED in one transaction.

### Applying migration 0011

Same procedure as `SALES_MODULE_CONTEXT.md` section 8, with role `postgres` in the Supabase SQL editor:

1. Take a backup (Supabase backup / `pg_dump`).
2. Dry run: paste `supabase/migrations/0011_ai_daily_sales_agent.sql` between `begin;` and `rollback;` and run it; it must complete
   without errors.
3. Run the real file (without `begin/rollback`). It is idempotent (`if not exists`, `create or replace`, `drop policy if exists`)
   and ends with `notify pgrst, 'reload schema';`.

It depends on objects from the sales module (`sales_today()`, `is_admin()`) and does not touch migrations 0001-0010.

## 6. Endpoint

`POST /api/ai/daily-sales/run` (`runtime = "nodejs"`, `maxDuration = 60`, no body). Errors are `{ "error": "<Spanish message>" }`.

| Status | When | Message |
|---|---|---|
| 200 | Briefing saved | body `{ "briefingDate": "YYYY-MM-DD", "generatedAt": "<ISO>" }` |
| 401 | Not signed in | No autenticado |
| 403 | Not ADMIN | Solo un administrador puede generar el briefing |
| 503 | `AI_ENABLED` not `true` or key missing (no run row, no model call) | El agente IA está desactivado. / Falta configurar OPENROUTER_API_KEY. |
| 409 | A run is already in progress | Ya se está generando un briefing |
| 502 | `MODEL_FAILED` | No se pudo contactar con el modelo de IA. Inténtalo más tarde. |
| 502 | `MODEL_FAILED` with `AUTH` | La clave del proveedor de IA no es válida. |
| 502 | `INVALID_JSON` | La IA devolvió una respuesta no válida. Se mantiene el último briefing. |
| 500 | `DB_ERROR` (start, context load or save) | No se pudo guardar el briefing. / No se pudieron cargar los datos del CRM. |

The response never contains the key or the raw model output.

## 7. Model output (JSON schema)

The model returns only JSON (Zod `modelBriefingSchema`; a json code fence or surrounding text is tolerated by `parseModelJson`):

```json
{
  "headline": "string (1-120)",
  "summary": "string (1-600)",
  "priorities": [{ "priority": "CRITICAL|HIGH|MEDIUM|LOW",
                   "type": "OVERDUE_INVOICE|QUOTE_EXPIRING|QUOTE_EXPIRED|ORDER_TO_INVOICE|OPPORTUNITY_FOLLOW_UP|LOW_STOCK|CUSTOMER|OTHER",
                   "title": "string (1-140)", "description": "string (1-400)", "suggested_action": "string (1-400)",
                   "ref": "invoice:<uuid> | null" }],
  "opportunities": [{ "title": "string", "description": "string", "ref": "opportunity:<uuid> | null" }],
  "wins": [{ "title": "string", "description": "string" }],
  "risks": [{ "title": "string", "description": "string", "severity": "HIGH|MEDIUM|LOW" }]
}
```

Caps: priorities at most 8; opportunities, wins and risks at most 5 each (missing arrays default to empty). Text is plain and
rendered as text. `ref` is resolved server side against the refs present in the context: a known ref becomes `entity_type`,
`entity_id` and `url` (`/sales/invoices/<id>`, `/sales/quotes/<id>`, `/sales/orders/<id>`, `/requests/<request_id>` or
`/opportunities`, `/sales/products/<id>`, `/sales/customers/<kind>/<id>`); an unknown ref is dropped (the item stays, without a
link), so the model can never inject a URL.

## 8. Flow

1. `readAiConfig()`; `startRun()` creates a RUNNING row (409 if one is live).
2. The context is loaded and sent as the user message after the system prompt.
3. First call to `AI_MODEL`. On `UNAVAILABLE`/`TIMEOUT` and with a fallback configured: one call to `AI_FALLBACK_MODEL`.
4. Parse and validate. If invalid and at least 5 s remain: one repair call with the previous answer and the Zod issues. Still invalid:
   `INVALID_JSON`.
5. `resolveRefs`, then `save_ai_daily_sales_briefing` stores the row (with `raw_context`, system `metrics` and `model`; tokens go to
   the run) and marks the run SUCCEEDED.
6. Any failure closes the run FAILED with the technical detail in `error`. A failure never overwrites a valid briefing.

## 9. Logs: `ai_agent_runs`

Every run is logged, including failures: `status`, `model` (the one that answered), `input_tokens`, `output_tokens`,
`duration_ms`, `error` (technical detail, e.g. `INVALID_JSON`, `Model request failed with status 429`, `STALE`) and `metadata`
(`attempts`, `fallback_used`, `repaired`). Only valid briefings go to `ai_daily_sales_briefings`. Server logs use `console.error`
and never contain the key or the raw model output.

## 10. UI

- `/sales` (ADMIN only): card "Briefing IA de hoy" (`BriefingCard`) with headline, top 3 priorities, wins count and the buttons
  "Generar briefing" / "Actualizar briefing" and "Ver completo". Without today's briefing it shows the last valid one; if the last
  run failed, a short notice says so. Failing reads (or missing tables) render an unavailable state, never an error page.
- `/sales/ai-briefing` (ADMIN only, optional `?date=YYYY-MM-DD`): summary, metrics, priorities, risks, opportunities, wins and the
  last 7 days of history.
- Priority tone: CRITICAL and HIGH clay, MEDIUM attention, LOW neutral, always with text and an icon.
- The button shows "Generando briefing..." and is disabled while running, then toasts the result and calls `router.refresh()`.

## 11. Security

- ADMIN only: the briefing summarises company-wide invoicing and receivables. Checked in the route, in the page (`requireAdmin()`),
  in RLS (`is_admin()`) and in every RPC.
- Reads and writes use the ADMIN's session (`createServerSupabaseClient()`); the manual agent never uses `createAdminClient()` or the
  service role. Only the cron route does (section 16).
- No personal contact data goes to the model (no email, phone or address); customer names and amounts do.
- Env vars are server-only; the key is redacted from provider error messages and never returned or logged.
- Free providers may log prompts. This is acceptable only because the CRM data is fictitious. Do not point a free model at real
  customer data.
- Output is validated (Zod), rendered as text, and links are built only from refs present in the context.

## 12. Costs

Input and output tokens are stored per run in `ai_agent_runs`. With `openrouter/free` the cost is zero; no cost in money is
estimated. At most 3 calls per run, and an ADMIN triggers each run by hand.

## 13. How to run

1. Apply migration 0011 (section 5).
2. In `.env.local` set `AI_ENABLED=true` and `OPENROUTER_API_KEY=<your key>` (or `AI_PROVIDER=google`, `GEMINI_API_KEY` and `AI_MODEL`) (optionally `AI_MODEL`, `AI_FALLBACK_MODEL`,
   `AI_TIMEOUT_MS`). Restart the dev server. On Vercel add the same variables and redeploy.
3. Sign in as ADMIN, open `/sales` and press "Generar briefing" (or open `/sales/ai-briefing`).
4. Tests: `npm test` (`tests/unit/ai-*.test.ts`, `tests/db/ai-daily-sales-agent.test.ts`).

## 14. Known limits

- `openrouter/free` is a router over many free models and all of them share one daily request cap on the account. Sources
  disagree on the figure (50 or 200 requests per day), so plan for the lower one. Each run uses 1 to 3 requests. When the cap is
  hit the call fails as `UNAVAILABLE` (429) and the run is `MODEL_FAILED`.
- A second cron delivery, or a manual click, that passes the "today's briefing exists" check while the first run is still
  `RUNNING` can, within a one-round-trip window, regenerate and replace that day's briefing.
- The model behind `openrouter/free` changes over time, and a free model may be unavailable or return weaker JSON. Set `AI_MODEL`
  (and `AI_FALLBACK_MODEL`) to a specific model if quality or availability matters.
- Free providers may log prompts (section 11). This includes the Google AI Studio free tier, which may use prompts to improve
  its models: use it only with fictitious data.
- `loadSystemPrompt()` runs in the route outside any try: a missing prompt file gives an unhandled 500 before any run starts.
- The failed-run notice on the dashboard compares `timestamptz` strings lexically (same PostgREST format, so it works).
- A run left RUNNING by a crashed function blocks new runs for up to 5 minutes, then `start_ai_agent_run` closes it as `STALE`.

## 15. Pending

Tramos 3 and 4 are done, see sections 17 and 18. Still pending: Configuración -> IA screen, per-seller briefings (`user_id` is already
in the table), cost estimation in money, more action types (section 18), and automatic execution of any action (not planned: every
change keeps a human approval).

## 16. Daily cron (Tramo 2)

A Vercel Cron Job generates the briefing without a user session.

```
Vercel Cron -> GET /api/cron/daily-sales-agent       app/api/cron/daily-sales-agent/route.ts
     isAuthorizedCron(header, CRON_SECRET)           lib/ai/cron-auth.ts
     readAiConfig (503) -> createAdminClient() -> hasBriefingFor(madridToday())
     -> runDailySalesWith({ supabase, permissions: SYSTEM_PERMISSIONS, trigger: "cron", config, store })
                                                     lib/services/ai/run-daily-sales.ts
```

The route also exports `POST` (same handler), with `runtime = "nodejs"`, `maxDuration = 60` and `dynamic = "force-dynamic"`.

### Schedule

`vercel.json`: `{ "crons": [{ "path": "/api/cron/daily-sales-agent", "schedule": "0 7 * * 1-5" }] }`. Cron expressions are UTC and run
Monday to Friday. On the Hobby plan Vercel runs the job at any minute within the scheduled hour, so the run happens between
08:00 and 08:59 Madrid in winter (UTC+1) and between 09:00 and 09:59 in summer (UTC+2).

### Authentication

Vercel calls the path with `GET` and `Authorization: Bearer <CRON_SECRET>`. `isAuthorizedCron` compares the header with the secret
in constant time (`timingSafeEqual`).

| Status | When | Body |
|---|---|---|
| 503 | `CRON_SECRET` not set | `{ "error": "CRON_SECRET no configurado" }` |
| 401 | Header missing, wrong scheme or wrong secret | `{ "error": "No autorizado" }` |
| 503 | AI config invalid (`AI_ENABLED` not `true`, missing key, ...) | the `readAiConfig` message |
| 200 | Today's (Madrid) briefing already exists | `{ "skipped": true, "briefingDate": "YYYY-MM-DD" }` |
| 200 | Briefing generated | `{ "briefingDate": "...", "generatedAt": "<ISO>" }` |
| 500 | The existence check failed | `No se pudo comprobar el briefing de hoy.` |
| other | The run failed | same status mapping as the manual endpoint (section 6), via `statusFor` |

### Idempotency

Vercel does not retry a failed invocation and may, rarely, deliver the same one twice. Two rules cover this:

- The cron never overwrites: if today's briefing exists (generated manually or automatically) it answers `skipped` and calls no
  model. The manual "Actualizar briefing" still replaces today's row.
- The DB lock (`start_ai_agent_run`, one RUNNING run per agent) blocks concurrent runs, so a duplicate delivery racing the first
  one gets 409.

There is no retry loop. If a run fails, the previous briefing is kept and the dashboard shows the failed-run notice.

### Service role scope and migration 0012

`createAdminClient()` (the service role) is used only in the cron route. The agent code receives the client by injection
(`createAgentStore(supabase)`, `runDailySalesWith`), so the manual endpoint keeps using the ADMIN session. The cron passes
`SYSTEM_PERMISSIONS` (every sales permission on).

`supabase/migrations/0012_ai_cron_system_access.sql` adds `is_service_role()` (`auth.role() = 'service_role'`) and
recreates `sales_report`, `start_ai_agent_run`, `finish_ai_agent_run` and `save_ai_daily_sales_briefing` so that they also accept the
service role. In `sales_report` the service role sees every document. Runs and briefings created by the cron have
`triggered_by` / `generated_by` null. Execute is revoked from `public` and `anon` and granted to `authenticated` and
`service_role`. The file is idempotent; apply it like 0011 (section 5: backup, dry run between `begin;` and `rollback;`, then the real run).
It depends on 0011 and does not touch migrations 0001-0011.

### Vercel setup

1. Apply migration 0012.
2. In the Vercel project settings add `CRON_SECRET` (random, at least 16 characters) and the AI variables of section 2, then redeploy.
   Vercel sends `CRON_SECRET` automatically as the bearer token.
3. Manage the job (view, run, disable) from the project's Cron Jobs settings.

### Test locally

With the dev server running and `CRON_SECRET` and the AI variables in `.env.local`:

```
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/daily-sales-agent
```

Without the header the answer is 401; a second call the same day answers `{ "skipped": true, ... }`.
Unit tests: `tests/unit/ai-cron.test.ts`.

## 17. Memory of the previous briefing (Tramo 3)

The briefing can explain what changed since the previous one. The model never computes anything: every comparison is
computed in code (`lib/ai/memory.ts`, pure function `buildBriefingMemory`) and sent to the model as `memory` in the context.

### What is compared

- Previous briefing: the most recent valid global briefing whose `briefing_date` is before today (Monday compares with
  Friday; a failed or missing day is skipped). The text names that date. With no history, `memory` is `null` and the model
  says nothing about changes.
- `metric_changes`: every `BriefingMetrics` value that differs from the previous briefing (decimal comparison for money).
- `resolved`: attention items of the previous briefing that are no longer in today's attention list, with a status computed
  in code: `aceptado` (accepted quote), `cobrado` (paid invoice) or `ya no está pendiente`.
- `recurring`: today's attention items that also appeared in consecutive previous briefings (`days` >= 2).
- The attention list is capped at 25 and the context stores `attention_truncated`. When today's list is cut, `resolved`
  keeps only `aceptado`/`cobrado`. A previous cut list without the ref stops the count and marks it `at_least`. A malformed
  history row ends streaks, and the comparison uses the newest valid row.

### Caps

- History read: the last 7 previous briefings (`loadHistory`). A history read error is logged and the run continues without memory.
- `resolved` and `recurring`: 10 entries each.
- Output `changes`: 5 entries, each with an optional `ref` resolved to an in-app link like opportunities.
- History rows with an unexpected `raw_context` shape never throw: they are not used for the comparison and end streaks.

### Storage and UI

Migration `supabase/migrations/0013_ai_briefing_changes.sql` adds `ai_daily_sales_briefings.changes jsonb not null default '[]'`
and recreates `save_ai_daily_sales_briefing` (keeping admin and service role access) to store it. Apply it like 0011 and
0012 (backup, dry run between `begin;` and `rollback;`, then the real run). Old rows default to `[]`.
Apply 0013 before deploying this code: the briefing reads select `changes` and fail without the column.

`/sales/ai-briefing` shows the section "Cambios desde el último briefing" between Prioridades and Riesgos (empty:
"Sin cambios destacados."). The dashboard card shows "N cambios desde el último briefing" when there are changes.
Unit tests: `tests/unit/ai-memory.test.ts` and `tests/unit/ai-briefings.test.ts`.

## 18. Actions with human approval (Tramo 4)

The briefing can propose concrete actions on real records. An ADMIN reviews, edits and approves or dismisses each one. Only an
approved action changes the CRM, and every proposal and decision is audited. Nothing is executed without a human.

### Tools and the objective's tool names

There is no model tool calling. A "tool" is an action type the model may propose inside the same validated briefing JSON
(`proposed_actions`, at most 5, default `[]`; Zod `proposedActionSchema` in `lib/ai/schemas.ts`).

| Action type | Objective tool name(s) | Effect once approved |
|---|---|---|
| `FOLLOWUP_TASK` | `create_followup_task`, `schedule_sales_reminder` | Inserts a `sales_tasks` row (`source 'AI'`) with title, notes and a due date |
| `OPPORTUNITY_NOTE` | `add_opportunity_note` | Appends a line to the existing `opportunities.notes` |
| `CUSTOMER_EMAIL` | `prepare_customer_email` | Nothing is changed or sent; the ADMIN gets an editable draft to open in their mail client or copy |

Model fields: `type`, `title` (1-140), `reason` (1-400), `ref`, and by type `due_in_days` (0-30, default `DEFAULT_DUE_IN_DAYS` = 3),
`note_text` (1-1000) or `email_goal` (1-400). `resolveActions` drops an action whose `ref` is not in the context, an
`OPPORTUNITY_NOTE` without an opportunity ref (`opportunity:` or `opportunity-request:`) and a `CUSTOMER_EMAIL` without an
invoice, quote, order or customer ref. The kept ones carry `entity_type`, `entity_id` and `url` resolved server side, so the model
cannot inject a link.

### Approval flow

1. `save_ai_daily_sales_briefing` (recreated in 0014) marks every `PROPOSED` row `SUPERSEDED`, of any day, so an older briefing never
   keeps actionable proposals. Then it inserts one row per proposed action whose `url` is an in-app path (starts with `/`, not
   `//` or `/\`).
2. `/sales/ai-briefing` shows "Acciones propuestas" after Prioridades (`components/ai/proposed-actions.tsx`): pending and decided
   actions, never superseded ones. The briefing card
   shows "N acciones propuestas" when N > 0. A read failure shows a fallback message, never an error page.
3. The ADMIN edits the proposal and approves it (server actions in `app/(crm)/sales/ai-briefing/actions.ts`, validated with Zod in
   `lib/validations/ai-actions.ts`, then the RPC `approve_ai_action`), or presses "Descartar" with an optional reason (max 400)
   (`dismiss_ai_action`).

What each type changes on approval (limits are checked in Zod and again in SQL, `P0001` Spanish messages):

- `FOLLOWUP_TASK`: input `{ title (1-140), notes? (max 1000), due_date }`, the date not before `sales_today()`. Inserts the task; the
  result is `{ task_id }`. Open tasks appear in "Tareas de seguimiento" in `/sales/pending` (button "Hecha", `complete_sales_task`) and,
  when due today or overdue, in the sales attention list as `TASK_DUE` (label "Tarea: <title>"). Both are ADMIN only.
- `OPPORTUNITY_NOTE`: input `{ note_text (1-1000) }`. Appends `[DD/MM/YYYY · <admin name>] <text>` on a new line of
  `opportunities.notes` (the name falls back to the email, then to "Administrador"). Both ref shapes resolve to the opportunity (`entity_id` is a request id exactly when `url` is
  `/requests/<entity_id>`). If the opportunity is gone: "La oportunidad ya no existe".
- `CUSTOMER_EMAIL`: input `{ subject (1-200), body (1-5000) }`. The result stores them. Nothing is sent from the CRM: the form
  offers "Abrir en mi correo" (mailto, `buildMailto` in `lib/ai/briefing-view.ts`) and "Copiar" (copies the subject, a blank line and
  the body). Both use the edited text.

The dismiss reason is capped at 400 characters in Zod and in SQL. An already decided action answers "Esta acción ya se ha decidido" (the row is locked with `for update`). Approving or dismissing
sets `decided_by` and `decided_at`.

### Audit: `ai_action_proposals` and `sales_tasks`

`ai_action_proposals`: `briefing_id` (cascade), `run_id`, `type`, `title`, `reason`, `payload` (`due_in_days` / `note_text` /
`email_goal`, plus `draft` `{subject, body}` once prepared), `entity_type`, `entity_id`, `url`, `status`, `decided_by`, `decided_at`,
`result`, `created_at`. Statuses:

| Status | Meaning |
|---|---|
| `PROPOSED` | Waiting for a decision |
| `EXECUTED` | Approved; `result` holds `{ task_id }`, `{ opportunity_id }` or `{ subject, body }` |
| `DISMISSED` | Rejected; `result` holds `{ reason }` (null when empty) |
| `SUPERSEDED` | A newer briefing was saved before a decision; kept for the audit trail, not shown |

`sales_tasks`: `title`, `notes`, `due_date`, `status` (`OPEN`, `DONE`), `entity_type`, `entity_id`, `url`, `source` (`AI`, `MANUAL`),
`proposal_id` (`on delete set null`, so tasks survive), `created_by`, `completed_at`, `completed_by`. RLS on both tables: `select`
for `is_admin()`, no write policies; all writes go through security definer RPCs (`approve_ai_action`, `dismiss_ai_action`,
`save_ai_action_draft`, `complete_sales_task`, `save_ai_daily_sales_briefing`) with `search_path = public`, `statement_timeout = '5s'`
and an admin check, granted to `authenticated` only. The helpers `lock_proposed_ai_action` and `check_ai_email_text` are revoked from
every client role.

### Email privacy

- The model never receives a contact email, phone or address. `buildEmailFacts` (`lib/ai/customer-email.ts`) builds the fact sheet by
  picking fields: company name, customer display name and, for a document, type, number, totals and dates. Amounts and dates are
  already formatted (`formatMoney`, `formatDocumentDate`), so the model only copies them. Extra columns on a row cannot reach the
  prompt.
- The recipient is read server side when the page renders the form (`listBriefingProposals` in `lib/services/ai/actions.ts`), only for
  `PROPOSED` `CUSTOMER_EMAIL` rows: contact -> `contacts.email`, company -> `companies.email`; a document uses its `contact_id` first,
  else its `company_id`. It goes only into the `mailto:` link in the browser of the ADMIN.

### The `customer_email` runs

"Preparar borrador" calls `POST /api/ai/actions/[id]/email-draft` (`maxDuration = 60`). Errors are `{ "error": "<Spanish message>" }`:
401 not signed in, 403 not ADMIN, 503 AI config (`readAiConfig`), 404 unknown action or record, 409 not a `CUSTOMER_EMAIL` or no longer `PROPOSED`
("Esta acción ya no está disponible; vuelve a cargar la página.", also returned when the proposal is decided or superseded while
the draft is being written),
500 loading data, and the briefing mapping (`statusFor`) for model failures. The flow reuses the briefing's `callModel`, time budget
(`RUN_BUDGET_MS`) and error mapping, with the prompt `lib/ai/prompts/customer-email-system.txt` (traced in `next.config.js` for
`/api/ai/actions/*/email-draft`). One model call plus one repair, no fallback model. The draft `{ subject (max 200), body (max 5000) }` is
saved with `save_ai_action_draft` and the editor opens prefilled; if `payload.draft` exists the editor opens directly.
Each draft is logged in `ai_agent_runs` with `agent_name 'customer_email'`, tokens and model, like the briefing runs (section 9).
The one-RUNNING-run rule applies per agent, so a draft cannot start while another draft runs ("Ya se está preparando un borrador").

### Why there is no agent loop or `MAX_AGENT_STEPS`

Proposals come in the same single, validated briefing answer, and the email draft is one on-demand call plus one repair. The model
never chooses a next tool or sees tool results, so there is no loop to bound. The hard caps are the existing ones: at most 3 model
calls per briefing run, at most 2 per draft, 5 proposals per briefing.

### Migration 0014

`supabase/migrations/0014_ai_agent_actions.sql` creates both tables, recreates `save_ai_daily_sales_briefing` and adds the RPCs above.
Apply it after 0011-0013 like those (backup, dry run between `begin;` and `rollback;`, then the real run); it is idempotent and
does not touch earlier migrations. Apply it before deploying this code: the briefing page and card read the proposals and the pending
page and attention list read `sales_tasks`. Tests: `tests/db/ai-agent-actions.test.ts`, `tests/unit/ai-customer-email.test.ts`,
`tests/unit/ai-proposed-actions.test.ts`.

### Known limits

- Regenerating the briefing supersedes an email draft that is being edited; saving it then asks to reload the page.
- Open task titles reach the model through the attention list (`TASK_DUE`, "Tarea: <title>"). Titles are written by the model or the
  ADMIN, but an ADMIN who types personal data in a title sends it to the model. Do not put personal data in task titles.
- Very long email bodies can exceed the URL limit of some mail clients in the `mailto:` link; "Copiar" is the fallback.
- The task list in `/sales/pending` shows only to admins with no salesperson, customer, status or amount filter; the date range applies
  to `due_date`.
- Dismiss validation errors show the Zod message itself, because the dialog has no field errors.
- A malformed `due_date` that reaches SQL raises a Postgres cast error instead of a `P0001` message; Zod catches it first.
- There are no component tests (vitest runs only node tests): the forms need a live check (generate, approve one of each, open the
  mailto, mark a task done).

## 19. Invoice PDF import

A user with `can_manage_invoices` drops a PDF on `/sales/invoices`; the model reads it, a person reviews the data and confirms
it, which creates an ISSUED invoice without an order. Spec: `docs/superpowers/specs/2026-11-23-invoice-pdf-import-design.md`.
Migration `0023_invoice_imports.sql` and the code win over the spec. It does not use `ai_agent_runs`; the token counts and the
model are stored on the import row.

### Flow

1. Drop zone (`components/sales/invoice-import-drop.tsx`) validates type and size (`lib/sales/invoice-import.ts`), then
   `startInvoiceImportAction` calls `start_invoice_import`, which creates the PENDING row and returns a signed upload URL.
2. The browser uploads the PDF straight to the bucket (it never passes through the server action).
3. `extractInvoiceImportAction` downloads the file with the service role, checks size and the `%PDF-` header, and runs
   `extractInvoice` (`lib/ai/invoice-extraction.ts`). The result is stored by `record_invoice_import_extraction`. If the model fails
   the review form still opens empty with a notice, and the error code is stored in `error`.
4. Review page `/sales/invoices/import/[importId]` (`components/sales/invoice-import-form.tsx`): PDF preview beside the editable
   form, matches for the customer by tax id, totals check against the printed ones (tolerance 0.01) and the "Ya cobrada" option.
5. `confirm_invoice_import` creates the invoice, or `discard_invoice_import` discards the import and the file is deleted.

### Model call and extraction

- `extractInvoice` never throws. Primary model with one repair call (the document is sent again), then the fallback model once, all
  inside the run time budget (`RUN_BUDGET_MS`); a failure returns a code (`AUTH`, `TIMEOUT`, `UNAVAILABLE`, `BAD_RESPONSE`,
  `INVALID_JSON`, `UNKNOWN`). It reuses `AI_MODEL`, `AI_FALLBACK_MODEL` and the other variables of section 2.
- The prompt is `lib/ai/prompts/invoice-extraction-system.txt` (English). The document is declared data, so text inside the PDF is
  never an instruction; missing values are `null`. The Zod schema (`invoiceExtractionSchema`) fills every field and allows at most
  200 lines; nothing the model returns is written to the CRM until a person confirms it.
- `callModelWithDocument` (`lib/ai/services/llm.ts`) sends the PDF per provider:
  - `google`: native `POST .../v1beta/models/<model>:generateContent` (the OpenAI-compatible endpoint of section 3 does not take
    PDFs), header `x-goog-api-key`, `inline_data` with the base64 PDF, `responseMimeType: "application/json"`, `maxOutputTokens: 8000`.
  - `openrouter`: the usual chat endpoint with a `file` content part (`file_data` as a base64 data URL). The model must accept PDFs.
  - Timeout, error classes and key redaction are shared with `callModel`.
- The prompt is read with `fs` (`loadInvoicePrompt`), so `/sales/invoices` must be listed in `outputFileTracingIncludes` in `next.config.js`, as in section 1. Currently it is NOT listed: add `"/sales/invoices": ["./lib/ai/prompts/*.txt"]` before deploying.

### Rules

- The invoice number is free text typed as printed. It must be unique ignoring case and surrounding spaces, and must not be in the
  CRM series (`<invoice_prefix>-<YYYY>-<NNNN+>`), so `next_document_number('invoice')` never collides. Imports never consume the sequence.
- Only the company currency (`company_settings.currency`) is accepted; another currency blocks the confirmation.
- Invoices with IRPF or any other withholding (non-zero rate or amount) are blocked: they are not supported yet.
- The totals are computed by the line triggers from the reviewed lines; the printed totals are only compared, as a warning.
- "Ya cobrada" records one payment for the whole total (date not before the issue date nor after today, method default transfer).
- Confirming is idempotent: a CONFIRMED import returns its invoice.

### Storage and tables (migration 0023)

- `invoice_imports`: `status` (PENDING, CONFIRMED, DISCARDED), `storage_path`, `original_name`, `size_bytes`, `extraction` (the model
  output as received, never edited), `model`, token counts, `error`, `invoice_id`, `created_by`, `decided_by`, `decided_at`. RLS: only
  SELECT for `can_manage_invoices`, own rows (ADMIN sees all). Every write is a security definer RPC: `start_invoice_import`,
  `record_invoice_import_extraction`, `discard_invoice_import`, `confirm_invoice_import`.
- Private bucket `invoice-imports`: 10 MB, `application/pdf` only, no `storage.objects` policies; all access is server-side with the
  service role, always after `requireSalesPermission("canManageInvoices")`. Path `<importId>/source.pdf`.
- Cleanup without a cron: `start_invoice_import` discards every PENDING import older than 7 days (any user) and returns the paths,
  and the service deletes those files.
- The route that runs the model (`/sales/invoices`) sets `maxDuration = 60`; the review page only reads the stored extraction.

### Privacy and known limits

- A real invoice contains personal and tax data. The Google AI Studio free tier may use prompts to improve its models, and free
  OpenRouter models may log them (section 11): real invoices need a paid model; use fictitious PDFs on the free tiers.
- Scanned PDFs depend on the model reading images; a weak model returns many `null` fields, which the reviewer completes.
- The 7-day cleanup only covers PENDING imports and runs when someone starts a new import.
