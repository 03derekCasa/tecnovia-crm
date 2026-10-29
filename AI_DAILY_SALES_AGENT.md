# AI daily sales agent - context

Handover document for the daily sales briefing (Tramo 1, branch `feature/ai-daily-sales`).
It describes what exists in the code. When this file, the design spec
(`docs/superpowers/specs/2026-10-29-ai-daily-sales-agent-design.md`) and the code disagree, the code and migration 0011 win.
UI copy is Spanish (Spain); code, comments and docs are English.

An ADMIN presses "Generar briefing" in Ventas. The CRM reads its own sales data with fixed queries, computes every figure, sends
a small JSON context to a model through OpenRouter or Google AI Studio (Gemini), validates the JSON answer and stores one global briefing per Madrid business
day. The agent is read-only: it never changes CRM records.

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
Vercel project settings) by hand. Do not commit values.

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
- Reads and writes use the ADMIN's session (`createServerSupabaseClient()`); the agent never uses `createAdminClient()` or the
  service role.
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
- The model behind `openrouter/free` changes over time, and a free model may be unavailable or return weaker JSON. Set `AI_MODEL`
  (and `AI_FALLBACK_MODEL`) to a specific model if quality or availability matters.
- Free providers may log prompts (section 11). This includes the Google AI Studio free tier, which may use prompts to improve
  its models: use it only with fictitious data.
- `loadSystemPrompt()` runs in the route outside any try: a missing prompt file gives an unhandled 500 before any run starts.
- The failed-run notice on the dashboard compares `timestamptz` strings lexically (same PostgREST format, so it works).
- A run left RUNNING by a crashed function blocks new runs for up to 5 minutes, then `start_ai_agent_run` closes it as `STALE`.

## 15. Pending (Tramos 2-4)

Tramo 2: scheduled run (cron endpoint protected by `CRON_SECRET`). Later tramos: Configuración -> IA screen, memory of previous
briefings, tool calling, per-seller briefings (`user_id` is already in the table), cost estimation in money, and any agent that
proposes or performs write actions (needs the `audit_log` described in `SALES_MODULE_CONTEXT.md` section 13).
