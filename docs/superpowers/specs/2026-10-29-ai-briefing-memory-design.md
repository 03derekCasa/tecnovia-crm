# AI daily sales agent, Tramo 3 (simple memory) - design

Source: `Objetivos Agente IA.md` section 30. Builds on Tramos 1-2 (`2026-10-29-ai-daily-sales-agent-design.md`,
`2026-10-29-ai-daily-sales-cron-design.md`).

## Goal

The briefing explains what changed since the previous briefing ("El importe vencido aumentó de 800 € a 1.200 €", "Dos
presupuestos pendientes ya fueron aceptados", "Esta oportunidad aparece por tercer día consecutivo") without the model
computing anything and without embeddings.

## Decisions (agreed with Derek)

- Compare with the most recent valid global briefing whose `briefing_date` is before today (Monday compares with Friday; a
  failed day is skipped). The text names that date.
- All comparisons are computed by the system from what is already stored (`metrics`, `raw_context`); no new history table.
- New output section `changes` (max 5) with optional `ref`, stored in a new column and shown on the page and as a count on
  the card. First briefing ever: empty memory, no comparison.

## Memory (computed in code, pure function)

`buildBriefingMemory(today: { context: DailySalesContext; metrics: BriefingMetrics }, history: PreviousBriefing[])`, where
`history` is up to 7 previous global briefings, newest first (`briefing_date`, `headline`, `priorities` titles, `metrics`,
`raw_context`). Returns `null` when `history` is empty, else:

- `previous`: `{ date, headline, priority_titles }` of `history[0]`.
- `metric_changes`: for each `BriefingMetrics` key whose value differs from `history[0].metrics` (decimal comparison for
  money strings): `{ metric, previous, current }`. Missing previous metrics are skipped.
- `resolved`: attention items of `history[0].raw_context.attention` whose `ref` is not in today's attention refs, max 10:
  `{ ref, label, now }`, where `now` is `"aceptado"` if the ref is in today's `accepted_quotes.items`, `"cobrado"` if it is
  an invoice ref in today's `recent_payments.items`, else `"ya no está pendiente"`.
- `recurring`: today's attention items that also appear in consecutive previous briefings, counting from `history[0]`
  backwards and stopping at the first briefing without the ref: `{ ref, label, days }` with `days` = consecutive briefings
  including today, only when `days >= 2`, max 10, sorted by `days` desc.
- Refs of `resolved` items are registered in the context ref map so their links resolve; the target is rebuilt from the ref
  key (`invoice:`, `quote:`, `order:`, `product:`, `customer:<kind>:`, `opportunity-request:`, `opportunity:` -> `/opportunities`).
- `history` items with an unexpected `raw_context` shape are ignored (no throw).

The context sent to the model gains `memory` (the object above or `null`). The prompt gains rules: use `memory` to describe
changes, cite `previous`/`current` values as given with their date, never compute differences, say nothing about changes when
`memory` is null.

## Model output

`modelBriefingSchema` gains `changes: [{ title (1-140), description (1-400), ref: string | null }]`, max 5, default `[]`.
`resolveRefs` resolves `changes` like `opportunities`. `BriefingContent` gains `changes: ResolvedChange[]`.

## Database (migration `0013_ai_briefing_changes.sql`)

- `alter table ai_daily_sales_briefings add column if not exists changes jsonb not null default '[]'`.
- `save_ai_daily_sales_briefing` recreated from 0012 (keeping `is_admin() or is_service_role()`) storing
  `coalesce(p_briefing -> 'changes', '[]')` on insert and on conflict update. Grants as in 0012.

## Loading history

`createAgentStore(supabase).loadHistory(before: string, limit = 7)`: global rows with `briefing_date < before`, newest first,
columns `briefing_date, headline, priorities, metrics, raw_context`. `loadDailySalesContext(supabase, permissions)` loads it
in parallel with the other sources and passes it to the builder. A history read error does not fail the run: log and use
empty history.

## UI

- `/sales/ai-briefing`: section "Cambios desde el último briefing" between Prioridades and Riesgos, rows like
  opportunities (title, description, "Ver ..." link when resolved). Empty: "Sin cambios destacados." For old briefings
  without the column value, treat as empty.
- Card: when `changes.length > 0`, a line "N cambios desde el último briefing" next to the wins count (singular "cambio").

## Testing

- Unit: memory builder (no history, metric up/down/unchanged, resolved accepted/paid/generic, recurring counts with a gap,
  malformed history ignored, caps), schema `changes`, `resolveRefs` for changes, ref target rebuild, loader passes history
  and survives a history error.
- DB: 0013 stores and replaces `changes`; old rows default to `[]`; service role and admin still save.
- Live: generate today against the existing previous briefings and check the changes section and links.
- `npx tsc --noEmit`, `npm test`, `npm run build`.

## Out of scope

Embeddings, model-written history summaries, trends beyond the previous briefing, Tramo 4 tools.
