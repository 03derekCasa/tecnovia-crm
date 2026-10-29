# AI Daily Sales Agent, Tramo 2 (cron) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A protected Vercel Cron endpoint generates the global daily briefing on weekdays, idempotently, using the service role only inside that route.

**Architecture:** Migration 0012 lets `service_role` run `sales_report` and the AI RPCs. Data access in reports and the context loader takes an injected Supabase client and permissions; one runner builds the agent deps for both the manual and the cron routes.

**Tech Stack:** Next.js 14 route handlers, Supabase (RLS, security definer RPCs), Vercel Cron, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-10-29-ai-daily-sales-cron-design.md` (and Tramo 1 spec `2026-10-29-ai-daily-sales-agent-design.md`).

## Global Constraints

- English code/comments/commits, Spanish UI and API error copy, no emoji. Reuse; no duplicated query logic; delete what becomes dead.
- `createAdminClient()` is used only in `app/api/cron/daily-sales-agent/route.ts`. Never read or print `.env*` files or secrets.
- New SQL: `security definer`, `set search_path = public`, `set statement_timeout = '5s'`. Do not modify migrations 0001-0011.
- Behaviour of the manual endpoint and of the sales pages must not change.
- Commits: Conventional Commits with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (or your model's line).
- Run the task's test files, `npx tsc --noEmit` and full `npm test` before committing. Never run `npm run build`, never open browsers.

## Review Focus

1. Cron call without or with a wrong `Authorization` header must not touch the database or the model (Task 3 test `rejects before any work`).
2. Duplicate Vercel delivery the same day: second call skipped, one row (Task 3 test `skips when today's briefing exists`).
3. Service role access must not widen anything for `anon` or sellers (Task 1 tests).
4. Manual button path unchanged (Task 2 test: existing agent/dashboard tests stay green; route still passes session client).
5. `sales_report` recreated in 0012 must match 0008 apart from the gate and the two flags (Task 1 test comparing outputs for an admin).

---

### Task 1: Migration 0012 and stub

**Files:** Create `supabase/migrations/0012_ai_cron_system_access.sql`; Modify `tests/db/supabase-stub.sql` (`auth.role()`); Test `tests/db/ai-cron-system-access.test.ts`.

**Produces:** `public.is_service_role()`; `sales_report`, `start_ai_agent_run`, `finish_ai_agent_run`, `save_ai_daily_sales_briefing` accept the service role (spec "Database"); execute granted to `service_role`.

- [ ] Stub: `auth.role()` returns `coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), case when auth.uid() is null then 'anon' else 'authenticated' end)`. Existing tests must stay green.
- [ ] Failing tests (act as service role inside a transaction: `SET LOCAL ROLE service_role` + `set_config('request.jwt.claim.role','service_role', true)`): `service role runs sales_report and sees all invoices` (an invoice created by a seller counts in `receivable_value`); `sales_report output for an admin is unchanged by 0012` (compare with the result computed after applying through 0011 on the same data); `service role starts, saves and finishes a run with null triggered_by and generated_by`; `anon cannot call the AI RPCs or sales_report`; `employee still cannot call the AI RPCs`.
- [ ] Implement the migration (copy `sales_report` from 0008 verbatim, change only the gate and `v_all`/`v_admin`; recreate the three AI RPCs from 0011 with the new check and `auth.uid()` left as is, which is null for the service role).
- [ ] Tests, tsc, full suite. Commit `feat(db): let the service role run the daily sales agent`.

### Task 2: Client injection and shared runner

**Files:** Modify `lib/services/sales/reports.ts`, `lib/ai/tools/sales-context.ts`, `lib/services/ai/agent-store.ts`, `lib/ai/daily-sales-agent.ts` (`AgentDeps.trigger`), `app/api/ai/daily-sales/run/route.ts`; Create `lib/services/ai/run-daily-sales.ts`; Tests `tests/unit/ai-daily-sales-agent.test.ts`, `tests/unit/ai-run-daily-sales.test.ts`.

**Produces:**
- `type Db = SupabaseClient<any>` (reuse whatever type `createServerSupabaseClient()` returns).
- `fetchSalesReport(supabase: Db): Promise<SalesReport>`; `fetchAttentionItems(supabase: Db, permissions: SalesPermissions, limit?: number): Promise<AttentionItem[]>`; `getSalesReport()` / `getAttentionItems()` keep signature and behaviour.
- `SYSTEM_PERMISSIONS: SalesPermissions` (all true) exported from `lib/sales/permissions.ts`.
- `loadDailySalesContext(supabase: Db, permissions: SalesPermissions)`.
- `createAgentStore(supabase: Db): AgentStore & { hasBriefingFor(date: string): Promise<boolean> }` (global row: `user_id is null`).
- `AgentDeps.trigger: "manual" | "cron"`, added to run metadata as `trigger`.
- `runDailySalesWith(input: { supabase: Db; permissions: SalesPermissions; trigger: "manual" | "cron"; config: AiConfig; store?: ReturnType<typeof createAgentStore> }): Promise<AgentResult>`.
- Manual route calls `runDailySalesWith({ supabase: createServerSupabaseClient(), permissions: getSalesPermissions(profile), trigger: "manual", config })`.

- [ ] Failing tests: `trigger is stored in run metadata` (agent test); runner test with mocked modules: `runner passes the given client to the store and the context loader`.
- [ ] Implement; existing `tests/unit/sales-dashboard.test.ts` and agent tests stay green.
- [ ] Tests, tsc, full suite. Commit `refactor(ai): inject the Supabase client into the daily sales agent`.

### Task 3: Cron endpoint and schedule

**Files:** Create `app/api/cron/daily-sales-agent/route.ts`, `lib/ai/cron-auth.ts`, `vercel.json`; Test `tests/unit/ai-cron.test.ts`.

**Consumes:** Task 2 runner and store; `createAdminClient()`; `readAiConfig()`; `madridToday()`; `statusFor()`.

**Produces:** `isAuthorizedCron(header: string | null, secret: string | undefined): "ok" | "missing_secret" | "unauthorized"` (constant-time compare with `crypto.timingSafeEqual` on equal-length buffers; length mismatch is unauthorized). Route handler `handle(request)` exported as `GET` and `POST`, with `runtime = "nodejs"`, `maxDuration = 60`, `dynamic = "force-dynamic"`. Responses exactly as in the spec "Code" section. `vercel.json`: `{ "crons": [{ "path": "/api/cron/daily-sales-agent", "schedule": "0 7 * * 1-5" }] }`.

- [ ] Failing tests: `isAuthorizedCron` cases (missing secret, null header, `Basic x`, wrong secret, right secret); route with mocked modules: `rejects before any work` (no admin client created, no store call), `503 when AI disabled`, `skips when today's briefing exists` (no run), `runs with the admin client, system permissions and trigger cron`, `maps ALREADY_RUNNING to 409`.
- [ ] Implement. Tests, tsc, full suite. Commit `feat(ai): add protected daily cron for the sales briefing`.

### Task 4: Documentation

**Files:** Modify `AI_DAILY_SALES_AGENT.md` (cron section: schedule and Madrid hours, auth, idempotency policy, service role scope, migration 0012, how to test with curl, Vercel setup), `README.md` (`CRON_SECRET`), `SALES_MODULE_CONTEXT.md` (migration list if it has one).

- [ ] Write docs from the code. tsc and full suite. Commit `docs(ai): document the daily briefing cron`.
