# AI Daily Sales Agent, Tramo 4 (actions with approval) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The briefing proposes follow-up tasks, opportunity notes and customer emails; an ADMIN edits and approves or dismisses each; approved ones change the CRM through audited RPCs.

**Architecture:** Proposals in the validated briefing JSON -> rows in `ai_action_proposals` (audit) -> ADMIN server actions call RPCs that execute (tasks in `sales_tasks`, notes appended, email drafts prepared on demand by the model).

**Tech Stack:** Next 16 App Router, React 19, Zod 4, Supabase RPC/RLS, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-10-29-ai-agent-actions-design.md`

## Global Constraints

- English code/comments/commits, Spanish UI copy, no emoji; existing components and tokens only; reuse; no dead or duplicated code.
- Do not modify migrations 0001-0013. New SQL: `security definer`, `set search_path = public`, `set statement_timeout = '5s'`, admin check.
- Nothing changes the CRM without an ADMIN approval; the model never gets emails, phones or addresses.
- Never read `.env*`; no browsers, dev servers or `npm run build`; never merge or push.
- Run the task's tests, `npx tsc --noEmit` and the full `npm test` before committing. Trailer `Co-Authored-By: <your model> <noreply@anthropic.com>`.

## Review Focus

1. Double click on "Aprobar" or two tabs: one execution only (Task 1 `double approve is rejected`).
2. Regenerating the same day must not lose executed actions or leave stale proposals actionable (Task 1 `supersede keeps executed`).
3. A proposal whose record was deleted: clear error, no crash (Task 1 `missing opportunity`).
4. The email fact sheet and prompt never include contact data (Task 3 `fact sheet has no contact data`).
5. Model proposes an action on a ref not in the input: dropped (Task 2 `unknown ref drops the action`).

---

### Task 1: Migration 0014

**Files:** Create `supabase/migrations/0014_ai_agent_actions.sql`; Test `tests/db/ai-agent-actions.test.ts`.

- [ ] Failing tests for every RPC behaviour in the spec "Database" (names: `saves proposals with the briefing`, `supersede keeps executed`, `service role saves proposals`, `approve task creates an open task`, `due date in the past is rejected`, `approve note appends a dated line`, `missing opportunity`, `approve email stores subject and body`, `double approve is rejected`, `dismiss stores the reason`, `complete task`, `employee and anon cannot read or call`, `save draft only on proposed emails`, `customer_email agent runs can start`).
- [ ] Implement (recreate `save_ai_daily_sales_briefing` from 0013; extend the run RPCs' allowed agent names if they restrict them). Tests, tsc, suite. Commit `feat(db): add audited AI action proposals and sales tasks`.

### Task 2: Proposals in the briefing

**Files:** Modify `lib/ai/schemas.ts`, `lib/ai/context.ts` (if helpers needed), `lib/ai/prompts/daily-sales-system.txt`, `lib/ai/daily-sales-agent.ts`; Tests `tests/unit/ai-schemas.test.ts`, `tests/unit/ai-actions.test.ts`.

**Produces:** `ACTION_TYPES`; `proposedActionSchema`; `ResolvedAction` (`type, title, reason, payload, entity_type, entity_id, url`); `resolveActions(actions, refs): ResolvedAction[]` applying the ref/type rules; `BriefingContent.proposed_actions` (not stored in the briefing row; passed to the save RPC as `proposed_actions`).

- [ ] Failing tests: valid actions, caps, defaults (`due_in_days` 3), `unknown ref drops the action`, `note needs an opportunity ref`, `email needs a document or customer ref`, agent passes resolved actions to save.
- [ ] Implement. Tests, tsc, suite. Commit `feat(ai): let the briefing propose actions`.

### Task 3: Email draft endpoint

**Files:** Create `lib/ai/prompts/customer-email-system.txt`, `lib/ai/customer-email.ts`, `lib/services/ai/actions.ts` (server reads/writes for proposals, fact sheet loader), `app/api/ai/actions/[id]/email-draft/route.ts`; Modify `next.config.js` (trace the new prompt for that route); Tests `tests/unit/ai-customer-email.test.ts`.

**Produces:** `emailDraftSchema` (`subject`, `body`); `buildEmailFacts(record): EmailFacts` (pure, no contact data); `draftCustomerEmail(deps)` (one call + one repair, time budget, run logging with agent `customer_email`); route returning `{ subject, body }` or `{ error }` with the Tramo 1 status mapping.

- [ ] Failing tests: `fact sheet has no contact data`, draft success, repair once then fail, auth error message, not PROPOSED -> 409.
- [ ] Implement. Tests, tsc, suite. Commit `feat(ai): draft customer emails on demand`.

### Task 4: Actions UI and tasks

**Files:** Create `app/(crm)/sales/ai-briefing/actions.ts` (server actions approve/dismiss/complete), `components/ai/proposed-actions.tsx` (+ small client forms), `lib/services/sales/tasks.ts`; Modify `app/(crm)/sales/ai-briefing/page.tsx`, `components/ai/briefing-card.tsx`, `lib/sales/pending.ts` + `lib/services/sales/pending.ts` + pending page (group "Tareas de seguimiento"), `lib/sales/attention.ts` + `lib/services/sales/reports.ts` (`TASK_DUE`); Tests `tests/unit/ai-proposed-actions.test.ts`, updates to pending/dashboard tests.

- [ ] Failing tests: mailto builder (encoding, no recipient case), task due attention items, pending group mapping, server action input validation.
- [ ] Implement per spec "UI" with `useSalesMutation` and `ActionResult`. Tests, tsc, suite. Commit `feat(ai): review and approve proposed actions`.

### Task 5: Documentation

- [ ] `AI_DAILY_SALES_AGENT.md` (Tramo 4 section: tools, approval flow, audit table, no loop / MAX_AGENT_STEPS note, email privacy, migration 0014), README (0014). Commit `docs(ai): document agent actions with approval`.
