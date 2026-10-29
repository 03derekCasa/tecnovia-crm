# AI daily sales agent, Tramo 4 (tools with human approval) - design

Source: `Objetivos Agente IA.md` sections 31-34. Builds on Tramos 1-3. Stack now: Next 16, React 19, Zod 4.

## Goal

The briefing proposes concrete actions on real records; an ADMIN reviews, edits and approves or dismisses each one; only
approved actions change the CRM, and every proposal and decision is audited. No action runs without a human.

## Decisions (agreed with Derek)

- Three action types: `FOLLOWUP_TASK` (covers `create_followup_task` and `schedule_sales_reminder`: a task with a due
  date), `OPPORTUNITY_NOTE` (`add_opportunity_note`: appended to the existing `opportunities.notes`), `CUSTOMER_EMAIL`
  (`prepare_customer_email`: an on-demand draft the ADMIN edits, then "Abrir en mi correo" (mailto) or "Copiar"; no
  sending from the CRM).
- ADMIN only, like the briefing.
- No agent loop: proposals come in the same validated briefing JSON (one structured step). The email draft is one model
  call (+ one repair) on demand. `MAX_AGENT_STEPS` is therefore not needed; documented as such.
- The model never receives contact emails, phones or addresses; the mailto recipient is read server side at click time.

## Model output

`modelBriefingSchema` gains `proposed_actions` (max 5, default `[]`):
`{ type: "FOLLOWUP_TASK" | "OPPORTUNITY_NOTE" | "CUSTOMER_EMAIL", title (1-140), reason (1-400), ref: string,
   due_in_days?: int 0-30 (FOLLOWUP_TASK, default 3), note_text?: string 1-1000 (OPPORTUNITY_NOTE), email_goal?: string 1-400 (CUSTOMER_EMAIL) }`.
Rules after Zod: the `ref` must resolve in the context ref map, else the action is dropped; `OPPORTUNITY_NOTE` needs an
opportunity ref (`opportunity:` or `opportunity-request:`); `CUSTOMER_EMAIL` needs an invoice, quote, order or customer
ref. Resolved actions carry `entity_type`, `entity_id`, `url`. Prompt: propose only useful, concrete actions on records in
the input, at most 5, never invent refs.

## Database (migration `0014_ai_agent_actions.sql`)

`ai_action_proposals`: `id uuid pk`, `briefing_id uuid not null references ai_daily_sales_briefings on delete cascade`,
`run_id uuid references ai_agent_runs`, `type text check (...)`, `title text not null`, `reason text not null`,
`payload jsonb not null` (due_in_days / note_text / email_goal; later `draft` {subject, body}), `entity_type text`,
`entity_id text`, `url text`, `status text not null check (PROPOSED|EXECUTED|DISMISSED|SUPERSEDED) default 'PROPOSED'`,
`decided_by uuid references profiles`, `decided_at timestamptz`, `result jsonb`, `created_at timestamptz default now()`.

`sales_tasks`: `id uuid pk`, `title text not null`, `notes text`, `due_date date not null`, `status text check (OPEN|DONE)
default 'OPEN'`, `entity_type text`, `entity_id text`, `url text`, `source text check (AI|MANUAL) not null`,
`proposal_id uuid references ai_action_proposals`, `created_by uuid references profiles`, `completed_at timestamptz`,
`completed_by uuid`, `created_at timestamptz default now()`.

RLS on both: select for `is_admin()`; no write policies. RPCs (`security definer`, `search_path = public`,
`statement_timeout = '5s'`, admin check; proposals saving also allows `is_service_role()` for the cron):
- `save_ai_daily_sales_briefing` recreated from 0013: after the upsert, mark every `PROPOSED` row `SUPERSEDED` (any day)
  and insert one row per `p_briefing -> 'proposed_actions'` item with an in-app url (run id, entity fields from the resolved action).
- `save_ai_action_draft(p_proposal_id, p_draft jsonb)`: only a `PROPOSED` `CUSTOMER_EMAIL`; stores `payload.draft`.
- `approve_ai_action(p_proposal_id, p_input jsonb) returns jsonb`: locks the row; only `PROPOSED`; by type:
  - `FOLLOWUP_TASK`: `p_input` `{ title, notes?, due_date }` (due_date >= `sales_today()`); inserts `sales_tasks`
    (`source 'AI'`); result `{ task_id }`.
  - `OPPORTUNITY_NOTE`: `p_input` `{ note_text }`; the opportunity id is resolved from the proposal (`opportunity` ->
    id, `opportunity-request` -> the opportunity of that request); appends
    `'[' || to_char(sales_today(), 'DD/MM/YYYY') || ' · ' || <admin display name> || '] ' || note_text` on a new line;
    result `{ opportunity_id }`. Missing opportunity: `P0001` "La oportunidad ya no existe".
  - `CUSTOMER_EMAIL`: `p_input` `{ subject, body }` (non-empty); result stores them; nothing is sent.
  Sets `EXECUTED`, `decided_by`, `decided_at`. Not `PROPOSED`: `P0001` "Esta acción ya se ha decidido".
- `dismiss_ai_action(p_proposal_id, p_reason text)`: `PROPOSED` -> `DISMISSED` with `result { reason }`.
- `complete_sales_task(p_task_id)`: `OPEN` -> `DONE` with `completed_at/by`; already done: no-op.
Input lengths are validated in SQL too (title <= 140, notes/note_text <= 1000, subject <= 200, body <= 5000).

## Email draft

`POST /api/ai/actions/[id]/email-draft` (ADMIN, `maxDuration = 60`): loads the proposal (must be `PROPOSED`
`CUSTOMER_EMAIL`), builds a small fact sheet from the linked record (document number, totals, due/valid dates, customer
display name, company name from `company_settings`), calls the configured model with a dedicated prompt
`lib/ai/prompts/customer-email-system.txt` (Spanish, polite, no invented facts, JSON `{ subject (<=200), body (<=5000) }`),
validates with Zod (one repair), saves via `save_ai_action_draft`, logs an `ai_agent_runs` row (`agent_name
'customer_email'`, tokens, model; start/finish RPCs accept that agent). Returns the draft. Reuses `callModel`, config,
time budget and error mapping from Tramo 1. The recipient email is fetched only by the page when rendering the mailto link.

## UI

- `/sales/ai-briefing`: section "Acciones propuestas" (after Prioridades). Each `PROPOSED` action: type label + icon,
  title, reason, "Ver ..." link, and an inline form:
  - task: title, due date (default today + due_in_days), notes -> "Crear tarea";
  - note: textarea prefilled -> "Añadir nota";
  - email: "Preparar borrador" -> subject + body editable -> "Abrir en mi correo" (mailto with recipient when known,
    subject, body), "Copiar" and "Marcar como preparado" (approve);
  - every action: "Descartar" (optional reason). Decided actions show their status and who/when.
  Mutations are server actions returning `ActionResult`, reusing `useSalesMutation`.
- Card: "N acciones propuestas" when > 0.
- Tasks: `/sales/pending` gains group "Tareas de seguimiento" (open tasks, due date, link, "Hecha" button); dashboard
  attention gains `TASK_DUE` items (open tasks due today or earlier) with the task title and its record link.

## Testing

DB: permissions (employee/anon blocked; service role saves proposals), approve per type, double approve rejected, dismiss,
supersede on regenerate keeps executed, note append format, complete task. Unit: schema and ref rules, action resolution,
fact sheet has no contact data, email draft flow with fake model (repair once, errors), pending/attention task items.
Live: generate, approve one of each, open the mailto, mark a task done. `tsc`, `npm test`, `npm run build`.

## Out of scope

Real email sending, assigning tasks to sellers, editing or deleting tasks, autonomous execution, multi-step agent loop.
