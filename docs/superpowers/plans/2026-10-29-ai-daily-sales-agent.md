# AI Daily Sales Agent (Tramo 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An ADMIN generates a validated, stored, read-only daily sales briefing from real CRM data via OpenRouter and sees it on `/sales` and `/sales/ai-briefing`.

**Architecture:** TypeScript in the Next.js app. Fixed Supabase reads (ADMIN session, RLS) build a small context with system-computed metrics; `callModel` sends it to OpenRouter; Zod validates (one repair); refs are resolved to real URLs server side; security definer RPCs store one global briefing per Madrid day and log every run.

**Tech Stack:** Next.js 14 App Router, TypeScript strict, Supabase (`@supabase/ssr`, RLS, RPC), Zod, sonner, lucide-react, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-10-29-ai-daily-sales-agent-design.md` (read it before any task).

## Global Constraints

- Code, comments, commits and docs in English; UI copy in Spanish. No emoji in code or UI.
- Only existing colours, tokens and components (`Card`, `StatCard`, `EmptyState`, clay/attention/brand tokens, `#111116/#55545F/#8A8996/#E3E2EC/#F4F4F8`).
- Env vars are server-only: `AI_ENABLED`, `OPENROUTER_API_KEY`, `AI_MODEL` (default `openrouter/free`), `AI_FALLBACK_MODEL` (optional), `AI_TIMEOUT_MS` (default `45000`). Never `NEXT_PUBLIC_*`. Never read or print `.env*` files.
- The agent never uses `createAdminClient()` / the service role; it reads with `createServerSupabaseClient()`.
- Every new SQL function: `security definer`, `set search_path = public`, `set statement_timeout = '5s'`, checks `public.is_admin()`.
- Max 3 model calls per run; max 1 fallback; max 1 repair. No loops.
- Do not modify migrations 0001-0010.
- Conventional Commits, each ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tests: `npm test -- <file>` for the task, full `npm test` and `npx tsc --noEmit` before each commit. Never run `npm run build` (the controller does). No browsers.

## Review Focus

1. Model answers with prose around the JSON or inside a ```json fence: must still parse (Task 2 test `parseModelJson strips fences and prose`).
2. Model invents a ref or a URL (`"ref":"invoice:<random uuid>"`, `"url":"https://evil"`): item kept, no link (Task 2 test `resolveRefs drops unknown refs and ignores model urls`).
3. Two clicks / two tabs at the same time: second gets 409, one row per day (Task 1 test `concurrent start is rejected`, Task 5 test `already running maps to 409`).
4. A run crashes mid-way (Vercel timeout) leaving RUNNING: next run after 5 minutes must work (Task 1 test `stale run is recovered`).
5. Briefing tables unreachable (migration not applied yet): `/sales` still renders (Task 6 test `getBriefingOverview returns empty state on db error`).

---

### Task 1: Migration 0011 (tables, RLS, RPCs)

**Files:**
- Create: `supabase/migrations/0011_ai_daily_sales_agent.sql`
- Test: `tests/db/ai-daily-sales-agent.test.ts`

**Interfaces:**
- Produces (SQL): tables `ai_agent_runs`, `ai_daily_sales_briefings` exactly as in the spec "Database" section; functions
  `start_ai_agent_run(p_agent text) returns uuid`,
  `finish_ai_agent_run(p_run_id uuid, p_status text, p_model text, p_input_tokens int, p_output_tokens int, p_error text, p_metadata jsonb) returns void`,
  `save_ai_daily_sales_briefing(p_run_id uuid, p_briefing jsonb) returns date` (returns the `briefing_date`; `p_briefing` keys: `headline, summary, metrics, priorities, opportunities, wins, risks, raw_context, model, input_tokens, output_tokens, metadata`; it upserts on `(briefing_date, user_id)` with `user_id null`, `generated_by = auth.uid()`, `generated_at = now()`, then sets the run SUCCEEDED with model/tokens/metadata/duration).
- Error: concurrent start raises `P0001` with message `Ya se está generando un briefing`. Non-admin calls raise `P0001` `Solo un administrador puede generar el briefing`.
- `finish_ai_agent_run` / `save_ai_daily_sales_briefing` on a run that is not RUNNING raise `P0001`.
- Stale rule: before inserting, `update ai_agent_runs set status='FAILED', error='STALE', finished_at=now() where agent_name=p_agent and status='RUNNING' and started_at < now() - interval '5 minutes'`.
- Grants: `execute` to `authenticated`; revoke from `anon`/`public`.

- [ ] **Step 1: Write failing tests** in `tests/db/ai-daily-sales-agent.test.ts` using `createTestDb()` and `t.as(userId, tx => ...)` (pattern of `tests/db/invoice-idempotency.test.ts`):
  - `admin starts, saves and the run is SUCCEEDED` — one briefing row, `briefing_date = public.sales_today()`, run status SUCCEEDED, tokens stored.
  - `concurrent start is rejected` — second `start_ai_agent_run('daily_sales')` while the first is RUNNING throws `Ya se está generando un briefing`.
  - `stale run is recovered` — set first run `started_at = now() - interval '6 minutes'` (as superuser), a new start succeeds and the old run is FAILED/`STALE`.
  - `regenerating the same day replaces the row` — two full runs: 1 row, second headline wins.
  - `earlier days are untouched` — insert (superuser) a row for yesterday; a run today leaves it unchanged; 2 rows.
  - `failed run leaves the briefing intact` — successful run, then start + `finish_ai_agent_run(..., 'FAILED', ..., 'INVALID_JSON', ...)`: briefing unchanged, run FAILED with error.
  - `employee cannot read or call` — EMPLOYEE with `sales_enabled` sees 0 rows in both tables and every RPC throws.
- [ ] **Step 2:** `npm test -- tests/db/ai-daily-sales-agent.test.ts` → FAIL (functions missing).
- [ ] **Step 3:** Write the migration. Unique index `ai_daily_sales_briefings (briefing_date, user_id) nulls not distinct`; partial unique index `ai_agent_runs (agent_name) where status = 'RUNNING'` (catch `unique_violation` in `start_ai_agent_run` and raise the Spanish P0001). RLS on, `select` policy `using (public.is_admin())` on both tables, no write policies. Header comment like other migrations.
- [ ] **Step 4:** Test passes; full `npm test` passes (existing-migrations test still green).
- [ ] **Step 5:** Commit `feat(db): add AI daily sales briefing tables and run RPCs`.

### Task 2: Schemas, JSON parsing, ref resolution, config

**Files:**
- Create: `lib/ai/schemas.ts`, `lib/ai/config.ts`
- Test: `tests/unit/ai-schemas.test.ts`, `tests/unit/ai-config.test.ts`

**Interfaces (Produces):**
- `PRIORITY_LEVELS = ["CRITICAL","HIGH","MEDIUM","LOW"] as const`; `PRIORITY_TYPES` = spec list; `RISK_LEVELS = ["HIGH","MEDIUM","LOW"] as const`.
- Zod `modelBriefingSchema` (spec "Model output"; `headline` 1-120, `summary` 1-600, `title` 1-140, `description`/`suggested_action` 1-400, `ref: string | null` optional default null; arrays: priorities max 8, opportunities/wins/risks max 5, all default `[]`). Types `ModelBriefing`, `DailyPriority`, `DailyOpportunity`, `DailyWin`, `DailyRisk` via `z.infer`.
- `type EntityType = "invoice" | "quote" | "order" | "opportunity" | "product" | "customer"`; `type RefTarget = { entity_type: EntityType; entity_id: string; url: string }`.
- `type ResolvedPriority = Omit<DailyPriority,"ref"> & { entity_type: EntityType | null; entity_id: string | null; url: string | null }`; same for `ResolvedOpportunity`.
- `type BriefingContent = { headline; summary; priorities: ResolvedPriority[]; opportunities: ResolvedOpportunity[]; wins: DailyWin[]; risks: DailyRisk[] }`.
- `type BriefingMetrics = { sales_today: string; sales_today_count: number; sales_month: string; pending_quotes: number; pending_quotes_value: string; pending_invoice_amount: string; orders_to_invoice: number; unpaid_amount: string; overdue_amount: string; overdue_count: number; average_ticket: string; conversion_rate: number }` (money as strings like the sales module).
- `parseModelJson(text: string): unknown` — trims, strips a ```json / ``` fence, else takes the substring from the first `{` to the last `}`; throws `Error("INVALID_JSON")` when nothing parses.
- `resolveRefs(b: ModelBriefing, refs: ReadonlyMap<string, RefTarget>): BriefingContent`.
- `formatZodIssues(error: ZodError): string` — one line per issue `path: message`, max 20 lines (used in the repair prompt).
- `config.ts` (`server-only`): `type AiConfig = { apiKey: string; model: string; fallbackModel: string | null; timeoutMs: number }`; `readAiConfig(env: NodeJS.ProcessEnv = process.env): { ok: true; config: AiConfig } | { ok: false; message: string }` — disabled when `AI_ENABLED` is not `"true"` (message `El agente IA está desactivado.`) or key empty (`Falta configurar OPENROUTER_API_KEY.`); `AI_TIMEOUT_MS` clamped 5000-55000; empty `AI_FALLBACK_MODEL` → null; fallback equal to model → null. `maskKey(key: string): string` → `sk-…` + last 4.

- [ ] **Step 1: Failing tests**: `accepts a valid briefing`, `rejects unknown priority`, `caps arrays (9 priorities fails)`, `defaults missing arrays to []`, `parseModelJson strips fences and prose` (inputs: fenced, `"Aquí tienes: {...} Saludos"`, plain), `parseModelJson throws INVALID_JSON on garbage`, `resolveRefs links known refs` (`invoice:<id>` → `/sales/invoices/<id>`), `resolveRefs drops unknown refs and ignores model urls` (extra `url` key in model JSON is stripped by Zod; unknown ref → nulls), `formatZodIssues lists paths`; config: `disabled when AI_ENABLED is not true`, `missing key`, `defaults model to openrouter/free and timeout 45000`, `clamps timeout`, `fallback equal to model is null`, `maskKey never shows the full key`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS, full suite + tsc.
- [ ] **Step 5:** Commit `feat(ai): add briefing schemas and AI config`.

### Task 3: OpenRouter client

**Files:**
- Create: `lib/ai/services/openrouter.ts`
- Test: `tests/unit/ai-openrouter.test.ts`

**Interfaces:**
- Consumes: `AiConfig` (Task 2).
- Produces: `type ChatMessage = { role: "system" | "user" | "assistant"; content: string }`; `type ModelResponse = { text: string; model: string; inputTokens: number; outputTokens: number }`; `type ModelErrorKind = "AUTH" | "UNAVAILABLE" | "TIMEOUT" | "BAD_RESPONSE"`; `class ModelError extends Error { kind: ModelErrorKind; status?: number }`; `callModel(input: { config: AiConfig; model: string; messages: ChatMessage[]; fetchImpl?: typeof fetch }): Promise<ModelResponse>`.
- Request: `POST https://openrouter.ai/api/v1/chat/completions`, headers `Authorization: Bearer <key>`, `Content-Type: application/json`, `X-Title: Tecnovia CRM`; body `{ model, messages, response_format: { type: "json_object" }, temperature: 0.2, max_completion_tokens: 2000 }`; `signal: AbortSignal.timeout(config.timeoutMs)`.
- Classification: 401/403 → AUTH; 402, 404, 408, 429, 5xx (incl. 524, 529) and network `TypeError` → UNAVAILABLE; `TimeoutError`/`AbortError` → TIMEOUT; 400/413/422, non-JSON body, missing `choices[0].message.content`, or a 200 body with `error` → BAD_RESPONSE. Error messages never include the key.
- Usage defaults to 0 when `usage` is absent; `model` from the response, else the requested one.

- [ ] **Step 1: Failing tests** with a fake `fetchImpl`: `sends model, json_object and bearer header`, `returns text, model and tokens`, `401 is AUTH`, `429 and 503 are UNAVAILABLE`, `timeout is TIMEOUT` (fake fetch rejecting with `DOMException("", "TimeoutError")`), `non-JSON body is BAD_RESPONSE`, `200 with error object is BAD_RESPONSE`, `error message does not contain the api key`.
- [ ] **Step 2-4:** FAIL → implement → PASS (+ full suite, tsc).
- [ ] **Step 5:** Commit `feat(ai): add OpenRouter chat client`.

### Task 4: Sales context (read tools)

**Files:**
- Create: `lib/ai/context.ts` (pure), `lib/ai/tools/sales-context.ts` (`server-only`)
- Test: `tests/unit/ai-context.test.ts`

**Interfaces:**
- Consumes: `RefTarget`, `BriefingMetrics` (Task 2); `SalesReport` (`lib/sales/report.ts`), `AttentionItem` (`lib/sales/attention.ts`), `getSalesReport`, `getAttentionItems` (`lib/services/sales/reports.ts`), `madridToday`, `addDaysToDate` (`lib/sales/status.ts`), `toMoneyString`.
- Produces:
  - `type ContextSources = { today: string; report: SalesReport; attention: AttentionItem[]; salesToday: { count: number; total: string }; recentPayments: { count: number; total: string; items: { invoice_id: string; invoice_number: string; customer_name: string | null; amount: string; payment_date: string }[] }; acceptedQuotes: { id: string; number: string; customer_name: string | null; total: string; accepted_at: string }[]; staleOpportunities: { id: string; title: string; stage: string; value: string; request_id: string | null; days_idle: number }[]; lowStock: { id: string; name: string; sku: string | null; stock_quantity: string; minimum_stock: string }[] }`.
  - `type DailySalesContext` = JSON object sent to the model: `{ date, metrics: BriefingMetrics, attention: { ref, kind, label, detail, amount }[], recent_payments, accepted_quotes, stale_opportunities, low_stock, top_customers: { name, invoiced }[], counts: {...full counts per list} }`; each list item carries `ref`.
  - `buildDailySalesContext(s: ContextSources): { context: DailySalesContext; refs: Map<string, RefTarget>; metrics: BriefingMetrics }` (pure). Metrics come from `report.kpis` + `salesToday` only. Attention refs are derived from `AttentionItem.href` (`/sales/invoices/<id>` → `invoice:<id>`, `/sales/quotes/<id>` → `quote:<id>`, `/sales/orders/<id>` → `order:<id>`, `/sales/customers/<kind>/<id>` → `customer:<kind>:<id>`, `/requests/<id>` → `opportunity-request:<id>` with url `/requests/<id>`, `/opportunities` → no ref). Lists capped at 10, attention at 25. Products → `/sales/products/<id>`; stale opportunities → `opportunity:<id>` with url `/requests/<request_id>` or `/opportunities`.
  - `loadDailySalesContext(): Promise<ReturnType<typeof buildDailySalesContext>>` (server): runs `getSalesReport()`, `getAttentionItems(25)` and four new queries in parallel with `createServerSupabaseClient()`:
    - sales today: `invoices` `status <> CANCELLED`, `issue_date = today` → count and sum `total`.
    - payments: `payments` not voided (check the 0008 column, `voided_at is null` or status), `payment_date >= today-6`, joined invoice number/customer; top 5 by amount.
    - accepted quotes: `sales_quotes` `accepted_at >= madridDayStartUtc(today, -6)` (`lib/sales/pending.ts`), top 5 by total.
    - stale opportunities: `opportunities` stage not in (WON,LOST), `updated_at < madridDayStartUtc(today, -6)`, oldest first, limit 10; `days_idle` computed in code.
    - low stock: `products` `active`, `track_stock`, then `isLowStock()` (`lib/sales/status.ts`), limit 10.
  - No email, phone, address, tax id or any `profiles` field goes into the context.

- [ ] **Step 1: Failing tests** for `buildDailySalesContext`: `empty CRM gives zero metrics and empty lists`, `metrics come from report kpis and sales today`, `attention items get refs from their href`, `lists are capped and counts keep the full size`, `context has no email or phone keys` (deep scan of keys), `stale opportunity ref points to its request`.
- [ ] **Step 2-4:** FAIL → implement both files → PASS (+ full suite, tsc).
- [ ] **Step 5:** Commit `feat(ai): build daily sales context from CRM data`.

### Task 5: Agent orchestrator and endpoint

**Files:**
- Create: `lib/ai/prompts/daily-sales-system.txt`, `lib/ai/daily-sales-agent.ts`, `lib/services/ai/agent-store.ts` (`server-only`), `app/api/ai/daily-sales/run/route.ts`
- Modify: `next.config.js` (`outputFileTracingIncludes["/api/ai/daily-sales/run"] = ["./lib/ai/prompts/*.txt"]`)
- Test: `tests/unit/ai-daily-sales-agent.test.ts`

**Interfaces:**
- Consumes: Tasks 2-4.
- Produces:
  - `type AgentStore = { startRun(): Promise<string>; finishRun(runId: string, r: { status: "FAILED"; model: string | null; inputTokens: number; outputTokens: number; error: string; metadata: Record<string, unknown> }): Promise<void>; saveBriefing(runId: string, p: SavedBriefingInput): Promise<string /* briefing_date */> }`; `class AlreadyRunningError extends Error`.
  - `type AgentDeps = { config: AiConfig; store: AgentStore; loadContext: () => Promise<ReturnType<typeof buildDailySalesContext>>; callModel: typeof callModel; systemPrompt: string }`.
  - `type AgentResult = { ok: true; briefingDate: string; generatedAt: string } | { ok: false; code: "ALREADY_RUNNING" | "MODEL_FAILED" | "INVALID_JSON" | "DB_ERROR"; message: string }`.
  - `runDailySalesAgent(deps: AgentDeps): Promise<AgentResult>` — never throws. Flow: `startRun` (AlreadyRunningError → ALREADY_RUNNING) → `loadContext` → messages `[system, user: JSON.stringify(context)]` → `callModel(primary)`; on `UNAVAILABLE`/`TIMEOUT` and a fallback model → one `callModel(fallback)`; `AUTH`/`BAD_RESPONSE` → no fallback → MODEL_FAILED → `parseModelJson` + `modelBriefingSchema.safeParse`; on failure `console.error` once and one repair call with the same model that answered (`assistant` = previous text, `user` = `"La respuesta no cumple el esquema. Corrige solo estos errores y devuelve únicamente el JSON:\n" + formatZodIssues`) → second failure INVALID_JSON → `resolveRefs` → `saveBriefing` with `metrics` from the context (never from the model), `raw_context`, tokens summed, `metadata: { attempts, fallback_used, repaired }`. Any failure after `startRun` calls `finishRun` FAILED (a failing `finishRun` is logged, not rethrown). Spanish messages: MODEL_FAILED `No se pudo contactar con el modelo de IA. Inténtalo más tarde.` (AUTH: `La clave de OpenRouter no es válida.`), INVALID_JSON `La IA devolvió una respuesta no válida. Se mantiene el último briefing.`, DB_ERROR `No se pudo guardar el briefing.`
  - `loadSystemPrompt(): string` reads `path.join(process.cwd(), "lib/ai/prompts/daily-sales-system.txt")` once (module cache).
  - `createAgentStore(): AgentStore` in `agent-store.ts` wraps the Task 1 RPCs with `createServerSupabaseClient().rpc(...)`; P0001 `Ya se está generando un briefing` → `AlreadyRunningError`.
  - Route: `export const runtime = "nodejs"; export const maxDuration = 60;` `POST`: `getCurrentUserAndProfile()` → 401 `No autenticado` / 403 `Solo un administrador puede generar el briefing` (role ADMIN); `readAiConfig()` not ok → 503 with its message (no run); then `runDailySalesAgent`. Status map: ok 200 `{ briefingDate, generatedAt }`; ALREADY_RUNNING 409; MODEL_FAILED / INVALID_JSON 502; DB_ERROR 500. Body on error `{ error: message }`.
- Prompt file: Spanish text from objective section 9 (priorities order 1-6, positives, no invented data, no recalculated figures, use only `ref` values present in the input or null, write in Spanish, concise) plus the exact JSON shape from the spec "Model output".

- [ ] **Step 1: Failing tests** with fake store/model/context: `happy path saves system metrics, not model metrics` (model JSON includes a bogus `metrics` key → stored metrics equal the context ones), `repairs once then succeeds` (2 calls, `metadata.repaired`), `fails after one repair` (exactly 2 calls, INVALID_JSON, finishRun FAILED), `falls back once on UNAVAILABLE` (2 calls, second with fallback model), `no fallback on AUTH`, `no fallback configured gives MODEL_FAILED`, `TIMEOUT uses fallback`, `already running maps to ALREADY_RUNNING without calling the model`, `context load failure marks the run FAILED`, `save failure gives DB_ERROR`, `never more than 3 model calls` (UNAVAILABLE primary, fallback returns invalid twice → 3 calls), `empty context still produces a briefing`. Route mapping: export a pure `statusFor(result: AgentResult): number` from the route module's sibling `lib/ai/daily-sales-agent.ts` and test `already running maps to 409`, `model failures map to 502`, `db error maps to 500`.
- [ ] **Step 2-4:** FAIL → implement → PASS (+ full suite, tsc).
- [ ] **Step 5:** Commit `feat(ai): add daily sales agent and run endpoint`.

### Task 6: Briefing reads and UI

**Files:**
- Create: `lib/services/ai/briefings.ts` (`server-only`), `components/ai/priority-label.tsx`, `components/ai/generate-briefing-button.tsx` (client), `components/ai/briefing-card.tsx`, `app/(crm)/sales/ai-briefing/page.tsx`
- Modify: `app/(crm)/sales/page.tsx` (render `<BriefingCard />` for `isAdmin` right after the KPI section; also in the empty-report branch), `app/(crm)/sales/layout.tsx` only if sub-navigation lists pages (add "Briefing IA" for admins following its pattern)
- Test: `tests/unit/ai-briefings.test.ts`

**Interfaces:**
- Consumes: `BriefingContent`, `BriefingMetrics`, `PRIORITY_LEVELS` (Task 2); endpoint (Task 5); `useSalesMutation` (`components/sales/use-sales-mutation.ts`), `formatMoney`, `formatDocumentDate`, `madridToday`, `addDaysToDate`, `Card`, `StatCard`, `EmptyState`, `requireAdmin`.
- Produces:
  - `type StoredBriefing = BriefingContent & { id; briefing_date: string; metrics: BriefingMetrics; model: string | null; generated_at: string }`.
  - `type BriefingOverview = { latest: StoredBriefing | null; isToday: boolean; lastRun: { status: string; error: string | null; started_at: string } | null; unavailable: boolean }`.
  - `getBriefingOverview(): Promise<BriefingOverview>` — latest briefing by `briefing_date desc` + last `ai_agent_runs` row (`agent_name='daily_sales'`); any DB error → `{ latest: null, isToday: false, lastRun: null, unavailable: true }` after `console.error` (never throws).
  - `getBriefingByDate(date: string): Promise<StoredBriefing | null>`; `listRecentBriefings(days = 7): Promise<{ briefing_date: string; headline: string; generated_at: string }[]>`.
  - Pure helpers exported from `lib/services/ai/briefings.ts`'s sibling `lib/ai/briefing-view.ts`: `lastGeneratedLabel(generatedAt: string, today: string): string` → `Último briefing generado hoy|ayer|el dd/mm/yyyy a las HH:MM.` (Europe/Madrid); `dayLabel(date, today)` → `Hoy` / `Ayer` / formatted date; `PRIORITY_DISPLAY: Record<PriorityLevel, { label: "Crítica"|"Alta"|"Media"|"Baja"; tone: "clay"|"attention"|"neutral" }>` (CRITICAL/HIGH clay, MEDIUM attention, LOW neutral).
- `PriorityLabel`: icon (CRITICAL `OctagonAlert`, HIGH `AlertTriangle`, MEDIUM `Clock3`, LOW `CircleAlert`) + text label + tone colour (`text-clay-600`, `text-attention-600`, `text-[#8A8996]`), icon `aria-hidden`.
- `GenerateBriefingButton({ hasToday: boolean })`: `useSalesMutation().run(async () => { POST; return res.ok ? { ok: true, message: "Briefing actualizado" } : { ok: false, message: body.error ?? "No se pudo generar el briefing." } })`; label `Generar briefing` / `Actualizar briefing`, while pending `Generando briefing...` with `disabled` and `aria-busy`. Same button styles as the dark primary links in `app/(crm)/sales/page.tsx`.
- `BriefingCard` (server, admin only): title "Briefing IA de hoy" with `Sparkles` icon and the generated time (HH:MM); headline; top 3 priorities (PriorityLabel, title, description, "Ver ..." link when `url`: invoice "Ver factura", quote "Ver presupuesto", order "Ver pedido", opportunity "Ver oportunidad", product "Ver producto", customer "Ver cliente"); `N noticias positivas` with `CheckCircle2`; buttons GenerateBriefingButton + link "Ver completo" (`/sales/ai-briefing`). Not today → `lastGeneratedLabel` notice; last run FAILED after the latest briefing → `La última generación falló. Se muestra el último briefing válido.`; none → short empty text + Generar button; `unavailable` → `El briefing IA no está disponible ahora mismo.` (page keeps working).
- Page `/sales/ai-briefing`: `requireAdmin()`; `?date=YYYY-MM-DD` validated (`/^\d{4}-\d{2}-\d{2}$/`, else today/latest); sections Resumen (headline + summary), Métricas (`StatCard` grid with the stored metrics, money via `formatMoney`), Prioridades (all, with links), Riesgos, Oportunidades, Resultados positivos, Histórico (last 7 days, `dayLabel`, current one marked with `aria-current`); generate button in the header; model name and generated time in small text. Empty sections show one `NoData`-style line.

- [ ] **Step 1: Failing tests**: `lastGeneratedLabel says ayer with Madrid time`, `dayLabel today/yesterday/older`, `PRIORITY_DISPLAY has a label and icon tone for every level`, `getBriefingOverview returns empty state on db error` (mock `@/lib/supabase/server` with `vi.mock` returning an error).
- [ ] **Step 2-4:** FAIL → implement → PASS (+ full suite, tsc).
- [ ] **Step 5:** Commit `feat(ai): show daily sales briefing on the sales dashboard and its page`.

### Task 7: Documentation

**Files:**
- Create: `AI_DAILY_SALES_AGENT.md`
- Modify: `README.md` (short "AI daily sales agent" section with the env var names and a link), `SALES_MODULE_CONTEXT.md` section 13 (one line: the read-only daily briefing exists, see `AI_DAILY_SALES_AGENT.md`)

**Interfaces:** Consumes everything above; documents real names only.

- [ ] **Step 1:** Write `AI_DAILY_SALES_AGENT.md` with the sections listed in the spec "Documentation" (architecture diagram in text, env vars with defaults and no values, model and fallback policy, tools/queries, tables and RPCs, endpoint and status codes, JSON schema, flow, errors and their messages, logs in `ai_agent_runs`, security (ADMIN only, RLS session, no service role, no PII), costs (tokens stored; free model), how to run, known limits of `openrouter/free` (shared daily request cap, model availability changes), Tramo 2-4 pending).
- [ ] **Step 2:** `npx tsc --noEmit` and `npm test` still pass. Commit `docs(ai): document the daily sales agent`.
