# AI Daily Sales Agent, Tramo 3 (memory) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The daily briefing receives system-computed changes since the previous briefing and returns a stored, linked `changes` section.

**Architecture:** A pure `buildBriefingMemory` compares today's context with up to 7 stored briefings; the context gains `memory`; the model output gains `changes`; migration 0013 stores them; the page and card show them.

**Tech Stack:** TypeScript, Zod, decimal.js, Supabase, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-10-29-ai-briefing-memory-design.md`

## Global Constraints

- English code/comments/commits, Spanish UI copy, no emoji; only existing components and tokens; reuse, no duplicated logic, no dead code.
- Do not modify migrations 0001-0012. New SQL: `security definer`, `set search_path = public`, `set statement_timeout = '5s'`.
- The model never computes figures; every comparison is computed in code.
- Never read `.env*`; no browsers, dev servers or `npm run build`; never merge or push.
- Run the task's tests, `npx tsc --noEmit` and the full `npm test` before committing. Commit trailer: `Co-Authored-By: <your model> <noreply@anthropic.com>`.

## Review Focus

1. Monday after a weekend, or a failed day: compares with the latest previous briefing, never with a missing date (Task 2 test `uses the newest previous briefing`).
2. Old briefings stored before 0013 / with an older `raw_context` shape must not crash the run or the page (Task 2 `malformed history is ignored`, Task 3 `old briefing without changes renders`).
3. A resolved item's link must point at the real record (Task 2 `resolved refs are registered with rebuilt urls`).
4. History read failure must not block the briefing (Task 2 `history error falls back to no memory`).
5. Money comparisons must not report "changed" for `"100"` vs `"100.00"` (Task 2 `equal decimals are not a change`).

---

### Task 1: Migration 0013

**Files:** Create `supabase/migrations/0013_ai_briefing_changes.sql`; Test `tests/db/ai-briefing-changes.test.ts`.

- [ ] Failing tests: `saves and replaces changes`; `existing rows default to an empty array` (insert a row as superuser before 0013 via `createTestDb({ through: "0012" })` then apply 0013 file); `service role still saves` (pattern of `tests/db/ai-cron-system-access.test.ts`); `employee still cannot save`.
- [ ] Implement per spec "Database" (copy `save_ai_daily_sales_briefing` from 0012, add `changes`). Tests, tsc, full suite.
- [ ] Commit `feat(db): store briefing changes`.

### Task 2: Memory builder, schema and loader

**Files:** Create `lib/ai/memory.ts`; Modify `lib/ai/schemas.ts`, `lib/ai/context.ts`, `lib/ai/tools/sales-context.ts`, `lib/services/ai/agent-store.ts`, `lib/ai/prompts/daily-sales-system.txt`, `lib/ai/daily-sales-agent.ts` (pass `changes` to save); Tests `tests/unit/ai-memory.test.ts`, updates to `tests/unit/ai-schemas.test.ts`, `tests/unit/ai-context.test.ts`, `tests/unit/ai-agent-store.test.ts`.

**Produces:** `type PreviousBriefing = { briefing_date: string; headline: string; priorities: unknown; metrics: unknown; raw_context: unknown }`; `type BriefingMemory` (spec "Memory"); `buildBriefingMemory(today, history): BriefingMemory | null`; `refTargetFromKey(ref: string): RefTarget | null` (in `lib/ai/context.ts`, reusing the existing href patterns' URL shapes); `ResolvedChange`; `BriefingContent.changes`; `store.loadHistory(before, limit?)`; `ContextSources.history: PreviousBriefing[]`; `DailySalesContext.memory: BriefingMemory | null`.

- [ ] Failing tests listed in the spec "Testing / Unit" plus the Review Focus names.
- [ ] Implement; `SavedBriefingInput` carries `changes`. Tests, tsc, full suite.
- [ ] Commit `feat(ai): compare the briefing with the previous one`.

### Task 3: UI and docs

**Files:** Modify `lib/services/ai/briefings.ts` (select and normalize `changes`, default `[]`), `components/ai/briefing-card.tsx`, `app/(crm)/sales/ai-briefing/page.tsx`, `AI_DAILY_SALES_AGENT.md`, `README.md` (migration 0013); Test `tests/unit/ai-briefings.test.ts`.

- [ ] Failing tests: `old briefing without changes renders` (normalize gives `[]`), copy helper for "N cambios desde el último briefing" singular/plural if added to `lib/ai/briefing-view.ts`.
- [ ] Implement per spec "UI" reusing the opportunities row markup and `isInternalPath`. Docs: memory section, migration 0013, Tramo 3 done. Tests, tsc, full suite.
- [ ] Commit `feat(ai): show changes since the previous briefing`.
