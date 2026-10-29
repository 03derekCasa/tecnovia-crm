# AI daily sales agent (Tramo 1) - design

Source: `Objetivos Agente IA.md` (sections 1-25, 28-29, 37, 39-40). Only Tramo 1 is in scope.

## Goal

An ADMIN presses "Generar briefing" in Ventas -> Resumen. The CRM reads its own sales data with fixed queries, computes every
figure, sends a small structured context to a model through OpenRouter or Google AI Studio (`AI_PROVIDER`), validates the JSON answer, stores one global briefing per
day and shows it on the sales dashboard and on `/sales/ai-briefing`. The agent is read-only: it never changes CRM records.

## Decisions (agreed with Derek)

- TypeScript inside the Next.js app (no Python service): same deploy on Vercel, reuses the session, RLS and permissions. Zod
  replaces Pydantic (allowed by the objective, section 11). No LangChain; a plain OpenAI-compatible HTTP call.
- Default model `openrouter/free`, optional `AI_FALLBACK_MODEL`; changing `AI_MODEL` switches model without code changes.
- Generating and viewing are ADMIN only (the briefing summarises company-wide invoicing and receivables).
- The agent reads through the ADMIN's RLS-protected session client, never the service role (SALES_MODULE_CONTEXT section 13).
- One global briefing per Madrid business day. Regenerating the same day replaces today's row; earlier days are never touched and
  form the history.
- Only valid briefings are stored in `ai_daily_sales_briefings`; every run, including failures, is logged in `ai_agent_runs`.
  A failure never overwrites a valid briefing. (Deviation from the objective: the briefing table has no `status` /
  `error_message`; those live on the run.)

## Architecture

```
ADMIN button -> POST /api/ai/daily-sales/run -> runDailySalesAgent()
  1. start_ai_agent_run('daily_sales')      (DB lock: one RUNNING run at a time)
  2. buildDailySalesContext()                (fixed queries, figures computed in code/SQL)
  3. callModel(system prompt, context)       (OpenRouter, timeout, one fallback model)
  4. parse + Zod validate                    (one repair call with the validation errors)
  5. resolve references -> real URLs         (only records present in the context)
  6. save_ai_daily_sales_briefing(...)       (upsert today's row) + finish_ai_agent_run(...)
```

Files (`lib/ai/`, all `server-only` except pure helpers):

| File | Purpose |
|---|---|
| `config.ts` | Reads and validates `AI_ENABLED`, `AI_PROVIDER`, `OPENROUTER_API_KEY` or `GEMINI_API_KEY`, `AI_MODEL`, `AI_FALLBACK_MODEL`, `AI_TIMEOUT_MS` with Zod. Exposes a masked key for logs/UI. |
| `prompts/daily-sales-system.txt` | System prompt (objective section 9) plus the output JSON shape. Read with `fs`; bundled via `outputFileTracingIncludes` for the API route (same pattern as the PDF fallback logo). |
| `schemas.ts` | Zod: `DailyPriority`, `DailyWin`, `DailyRisk`, `DailyOpportunity`, `DailySalesBriefing` (model output) and the stored briefing type. Pure, unit-tested. |
| `tools/sales-context.ts` | Deterministic read functions and `buildDailySalesContext()`. |
| `services/llm.ts` | `callModel()`: one HTTP call, `AbortSignal.timeout`, returns text + usage; classifies errors (auth, unavailable, timeout, bad response). |
| `daily-sales-agent.ts` | Orchestrator `runDailySalesAgent(userId)`; returns a typed result, never throws to the route. |
| `briefings.ts` (in `lib/services/ai/`) | Reads: today's briefing, a briefing by date, last 7 days list, last run. |

## Context (what the model receives)

Built by `buildDailySalesContext()`; never `select *`, never personal contact data (email, phone, address), never HR data.

- Reused as is: `sales_report(12)` KPIs (invoiced this month, open quotes count/value, orders to invoice count/value, receivable
  count/value, overdue count/value, average ticket, conversion, pipeline) and top 5 customers; `getAttentionItems(25)` (overdue and
  partial invoices, quotes expiring within 7 days and expired, orders to invoice, opportunities without a quote, customers with
  pending documents).
- New queries (Madrid dates from `madridToday()`):
  - `getSalesToday()`: count and total of non-cancelled invoices issued today.
  - `getRecentPayments(7)`: non-voided payments of the last 7 days (count, total, top 5 with invoice number and customer).
  - `getRecentlyAcceptedQuotes(7)`: quotes accepted in the last 7 days (number, customer, total).
  - `getStaleOpportunities(7)`: open opportunities (not WON/LOST) without updates for 7+ days (title, stage, value, days idle).
  - `getLowStockProducts()`: active tracked products with `stock_quantity <= minimum_stock` (name, sku, stock, minimum).
- Every listed record carries a `ref` like `invoice:<uuid>`, `quote:<uuid>`, `order:<uuid>`, `opportunity:<uuid>`,
  `product:<uuid>`, `customer:contact:<uuid>`. Lists are capped (10 per group) and the context states the full counts.
- Empty CRM: the context is still valid (zeros and empty lists); the model is told to say there is nothing pending.

## Model output and validation

Model returns only JSON:

```json
{
  "headline": "string (<= 120)",
  "summary": "string (<= 600)",
  "priorities": [{ "priority": "CRITICAL|HIGH|MEDIUM|LOW", "type": "OVERDUE_INVOICE|QUOTE_EXPIRING|QUOTE_EXPIRED|ORDER_TO_INVOICE|OPPORTUNITY_FOLLOW_UP|LOW_STOCK|CUSTOMER|OTHER", "title": "string", "description": "string", "suggested_action": "string", "ref": "invoice:<uuid> | null" }],
  "opportunities": [{ "title": "string", "description": "string", "ref": "opportunity:<uuid> | null" }],
  "wins": [{ "title": "string", "description": "string" }],
  "risks": [{ "title": "string", "description": "string", "severity": "HIGH|MEDIUM|LOW" }]
}
```

- Metrics are not asked from the model: the stored `metrics` are the system figures (`sales_today`, `sales_month`,
  `pending_quotes`, `pending_quotes_value`, `pending_invoice_amount`, `unpaid_amount`, `overdue_amount`, `overdue_count`,
  `average_ticket`, `conversion_rate`).
- Array sizes are capped (priorities <= 8, others <= 5). Text is plain (rendered as text, never HTML).
- `ref` is resolved server side against the refs present in the context: known refs become `entity_type`, `entity_id` and `url`
  (`/sales/invoices/<id>`, `/sales/quotes/<id>`, `/sales/orders/<id>`, `/requests/<request_id>` or `/opportunities`,
  `/sales/products/<id>`, `/sales/customers/<kind>/<id>`); unknown refs are dropped (the item stays, without a link).
- Parsing: strip a ```json fence if present, `JSON.parse`, Zod `safeParse`. On failure: log, send one repair request (previous
  answer + the Zod issues), validate again. Second failure: run marked FAILED with error `INVALID_JSON`. At most 3 model calls per
  run (primary, fallback on availability error, one repair).
- Request uses `temperature: 0.2`. OpenRouter adds `response_format: { type: "json_object" }`, `max_completion_tokens: 4000`, `reasoning: { effort: "low", exclude: true }`. Google adds `max_tokens: 4000`, `reasoning_effort: "low"` and no `response_format` (undocumented in its compat layer; Zod plus one repair cover it). No reasoning is stored. Missing, null or empty content is `UNAVAILABLE` (fallback runs); set `AI_FALLBACK_MODEL` to a concrete free non-reasoning model when using `openrouter/free`.

## Model call and fallback

- OpenRouter: `POST https://openrouter.ai/api/v1/chat/completions`; Google: `POST https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` (`AI_MODEL` required, no default). Headers `Authorization: Bearer <key>`, `X-Title`.
- Timeout `AI_TIMEOUT_MS` (default 45000) with `AbortSignal.timeout`. The route sets `maxDuration = 60`.
- Error classes: `AUTH` (401/403: no fallback), `UNAVAILABLE` (404 model, 408, 429, 5xx, network), `TIMEOUT`, `BAD_RESPONSE`.
- `UNAVAILABLE` or `TIMEOUT` on the primary and `AI_FALLBACK_MODEL` set: exactly one call to the fallback. No loops.
- Usage (`prompt_tokens`, `completion_tokens`) and the model that answered (`model` field of the response) are recorded.

## Database (migration `0011_ai_daily_sales_agent.sql`)

New migration only; earlier migrations untouched. Tested first inside a transaction ending in ROLLBACK, and in PGlite tests.

`ai_agent_runs`: `id uuid pk`, `agent_name text not null`, `triggered_by uuid null references profiles`, `status text not null check
(RUNNING|SUCCEEDED|FAILED)`, `model text`, `input_tokens int`, `output_tokens int`, `duration_ms int`, `error text`, `metadata jsonb
not null default '{}'` (attempts, fallback used, repair used), `started_at timestamptz not null default now()`, `finished_at
timestamptz`. Partial unique index on `(agent_name) where status = 'RUNNING'`.

`ai_daily_sales_briefings`: `id uuid pk`, `briefing_date date not null`, `user_id uuid null` (null = global, reserved for per-seller
briefings), `headline text not null`, `summary text not null`, `metrics jsonb`, `priorities jsonb`, `opportunities jsonb`, `wins
jsonb`, `risks jsonb`, `raw_context jsonb`, `model text`, `run_id uuid references ai_agent_runs`, `generated_by uuid references
profiles`, `generated_at timestamptz not null`, `created_at timestamptz not null default now()`, `updated_at`. Unique
`(briefing_date, user_id) nulls not distinct`.

RLS enabled on both; `select` for `is_admin()` only; no insert/update/delete policies. Writes through security definer RPCs, each
checking `is_admin()` and with `set statement_timeout = '5s'`:

- `start_ai_agent_run(p_agent text) returns uuid`: marks RUNNING runs older than 5 minutes as FAILED (`STALE`), then inserts a
  RUNNING run; a concurrent RUNNING run raises `P0001` "Ya se está generando un briefing".
- `finish_ai_agent_run(p_run_id, p_status, p_model, p_input_tokens, p_output_tokens, p_error, p_metadata)`: only a RUNNING run;
  sets `finished_at` and `duration_ms`.
- `save_ai_daily_sales_briefing(p_run_id, p_briefing jsonb)`: upserts the row for `sales_today()` and `user_id is null`, then marks
  the run SUCCEEDED, in one transaction.

## API

`POST /api/ai/daily-sales/run` (route handler, `runtime = "nodejs"`, `maxDuration = 60`):

- Not signed in: 401. Not ADMIN: 403. `AI_ENABLED` false or key missing: 503 with a clear message (no run row, no model call).
- Already running: 409. Success: 200 `{ briefingDate, generatedAt }`. Model/validation failure: 502 with a short Spanish message;
  details stay in `ai_agent_runs.error`. Database error: 500. The response never contains the key or raw model output.

## UI (existing components and tokens only)

- Sales dashboard (`/sales`), ADMIN only: card "Briefing IA de hoy" under the KPIs: generated time, headline, top 3 priorities
  (label + icon + colour, amount when present, "Ver ..." link), count of wins, buttons "Actualizar briefing" (or "Generar briefing"
  when there is none today) and "Ver completo". Without today's briefing it shows the last valid one with "Último briefing
  generado <día> a las <hh:mm>." If the last run failed, a short notice says so.
- `/sales/ai-briefing` (ADMIN only, `?date=YYYY-MM-DD` optional): Resumen, Métricas (StatCard), Prioridades, Riesgos,
  Oportunidades, Resultados positivos, Histórico (last 7 days, links to each date; today / ayer labels).
- Priority display: CRITICAL and HIGH use the clay tone, MEDIUM attention, LOW neutral, always with text and a distinct icon.
- Button (client): pending flag state, label "Generando briefing...", `disabled` while running, success toast
  "Briefing actualizado", error toast with the API message, then `router.refresh()`.
- The CRM never breaks: briefing reads failing or tables missing render the card's empty/error state, not an error page.

## Configuration

Server-only env vars, documented in `.env.example` / README and `AI_DAILY_SALES_AGENT.md`; never `NEXT_PUBLIC_*`:
`AI_ENABLED=true`, `AI_PROVIDER=openrouter`, `OPENROUTER_API_KEY=` (or `GEMINI_API_KEY=` with `google`), `AI_MODEL=openrouter/free`, `AI_FALLBACK_MODEL=` (optional), `AI_TIMEOUT_MS=45000`.
Derek adds the key to `.env.local` himself.

## Testing

- Unit (Vitest): schemas (valid, invalid, caps), JSON extraction, ref resolution (known, unknown, injected URL ignored), context
  builder on empty and populated sources, config parsing, `callModel` error classification with mocked `fetch` (401, 429, 500,
  timeout, non-JSON body), orchestrator (repair once then fail, fallback once, auth error without fallback, empty CRM).
- DB (PGlite harness): RLS (non-admin reads nothing, cannot call RPCs), concurrent `start_ai_agent_run` rejected, stale run
  recovery, upsert keeps one row per day and leaves earlier days untouched, failed run leaves the briefing intact.
- Browser (controller, one browser): generate against the real Supabase with `openrouter/free`, double click, wrong key,
  disabled AI, page and history, every priority link opens its record.
- `npx tsc --noEmit`, `npm test`, `npm run build`.

## Documentation

`AI_DAILY_SALES_AGENT.md`: architecture, env vars, model, tools, tables, endpoint, JSON schema, flow, errors, logs, security,
costs (tokens recorded; free model costs nothing), pending (Tramo 2 cron, Configuración -> IA, memory, tools). README gets a
short section.

## Out of scope

Cron and `CRON_SECRET` endpoint (Tramo 2), Configuración -> IA screen, memory of previous briefings, tool calling or any write
action, per-seller briefings, cost estimation in money.
