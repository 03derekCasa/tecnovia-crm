# Invoice PDF import with AI extraction - design

Date: 2026-11-23. Status: approved approach (1a + 2a); builder-check questions answered; design approved by Derek on 2026-11-23.

## Intent

Derek wants to drop a PDF of a sales invoice onto the Sales "Facturación" tab and have the AI agent read it. Before
anything is saved, the extracted data appears in an editable review form; only on confirmation is the invoice written
to the database. The PDFs are sales invoices (what the company bills its customers): either the CRM's own PDF format or
invoices issued with another program (for example historical invoices or invoices issued elsewhere that must now be
collected and reported here).

This follows the agent's core rule (decision note `ai-actions-human-approval`): the AI proposes, a human confirms, and
both the proposal and the decision are audited.

## Goals

- Drop a PDF (or pick it with a button) on `/sales/invoices`; the AI extracts customer, invoice number, issue and due
  dates, currency, lines (description, quantity, unit price, discount %, tax rate), totals and notes.
- Review form with every field editable; customer matched against existing companies/contacts; CRM-computed totals
  compared with the totals printed on the PDF.
- On confirmation, the invoice is a full issued invoice (option A): listed in Facturación and Cobros pendientes,
  accepts payments, counts in reports and is visible to the daily briefing (overdue, etc.). It keeps its original
  number and is marked "Importada". No sales order is invented.
- The original PDF is kept privately and downloadable from the invoice detail.
- Duplicate numbers (including an `INV-...` the CRM itself issued) are rejected with a clear message.
- Audit: what the AI extracted and what the user saved are both stored.

## Non-goals

- Supplier/purchase invoices (no purchases model exists; not wanted).
- Creating customers or products automatically. Lines are not linked to catalog products.
- Batch import of many PDFs at once (one PDF per import).
- Editing an imported invoice after confirmation beyond what any issued invoice allows (payments, cancel).
- Credit notes / down-payment types from PDFs: imports are `STANDARD` only.

## Anti-goals

- Anything written to `invoices` without an explicit human confirmation.
- The model receiving more than the PDF itself (no CRM customer data, emails or phones are sent to the model).
- Breaking the existing order -> invoice flow, its numbering sequence, or cancel/payment behaviour of normal invoices.

## Constraints

- Stack: Next.js 16 App Router, React 19, Supabase (RLS + definer RPCs), Zod 4, Vitest with PGlite DB tests.
- AI config from `lib/ai/config.ts` (`AI_ENABLED`, `AI_PROVIDER`, `AI_MODEL`, `AI_FALLBACK_MODEL`, `AI_TIMEOUT_MS`).
  Live provider is Google (free tier). Derek confirmed the data in this CRM is fictitious, so the free tier is fine for
  now; the paid-model pending item in STATUS.md still applies before real data.
- Vercel request body limit 4.5 MB: the PDF must not go through a server action body. Signed direct upload to Supabase
  Storage, as in web pages phase 4 (`lib/services/web/media.ts`).
- Every DB function sets `statement_timeout`; every storage request has a time limit.
- Migration `0023` is dry-run by Derek in `BEGIN ... ROLLBACK` before he applies it.
- Only existing colours and components (reuse `components/sales/line-editor.tsx`, `document-totals.tsx`, money input,
  existing dialogs and buttons).
- Permission: the same as managing invoices (`can_manage_invoices()` / `requireSalesPermission("canManageInvoices")`).

## Approaches considered

1. How the model reads the PDF
   - **1a (chosen): send the PDF itself to the model.** Gemini reads PDFs natively (tables, columns, scanned pages).
     The OpenAI-compatible endpoint used today does not document PDF input, so `lib/ai/services/llm.ts` gains a
     document call: Google native `generateContent` with the PDF as inline base64 data; OpenRouter with its `file`
     content part. Shared timeout, error kinds, key redaction and fallback model stay as they are.
   - 1b: extract text on the server and send text through the current call. Provider-agnostic, but fails on scanned
     PDFs and loses table structure, which is what matters most here.
2. Where the proposal lives until confirmation
   - **2a (chosen): new `invoice_imports` table.** Holds the uploaded file path, the AI extraction, status
     (`PENDING`, `CONFIRMED`, `DISCARDED`), who and when, model and tokens. One definer RPC confirms: creates the invoice
     and lines atomically and marks the import confirmed. Keeps the audit (AI proposal vs saved data) and lets abandoned
     uploads be cleaned up.
   - 2b: stateless (extraction returned to the browser, saved only on confirm). Simpler, but no audit and orphan files.
   - Rejected: reusing `ai_action_proposals` (0014). It requires a `briefing_id` and is admin-only; an invoice import by
     an invoicing user does not belong to a daily briefing.

## Design

### Flow

1. On `/sales/invoices` (only when the AI is configured, i.e. `readAiConfig().ok`, and the user can manage invoices) a
   drop zone and an "Importar factura PDF" button appear. Accepted: `application/pdf`, max 10 MB.
2. Client calls a server action that validates name/size/type, inserts an `invoice_imports` row (`PENDING`) and returns
   a signed upload URL for `<importId>/source.pdf` in a new private bucket. The browser uploads directly.
3. Client calls the extract action with the import id. The server downloads the PDF from storage (time-limited), checks
   the `%PDF-` magic bytes and size, sends it to the model with a fixed extraction prompt, validates the JSON with Zod
   (one repair attempt, then the fallback model, mirroring the briefing), stores the raw validated extraction plus
   model/token counts on the row, and returns it.
4. The user lands on the review page `/sales/invoices/import/[importId]` (a page, so a reload or a later visit to a
   `PENDING` import still works). The form is prefilled from the extraction:
   - Customer: the server looks up companies/contacts by normalised tax id (and shows candidates by name when no tax id
     matches). The user can pick an existing company/contact or keep "solo datos del PDF" (name, tax id, address,
     email, phone stored as the invoice snapshot, which the table already allows).
   - Number, issue date, due date (if missing: issue date + `company_settings.invoice_due_days`), currency, notes.
   - Lines in the existing line editor. Totals computed with the same rules as the DB (`decimal.js` helpers in
     `lib/sales/money.ts`); if they differ from the PDF's printed subtotal/tax/total by more than 0.01, a warning shows
     both values. The warning does not block confirming.
   - A preview/download link of the original PDF beside the form.
   - Fields the model could not read are empty and flagged; Zod validation in Spanish on submit.
5. "Confirmar e importar" calls `confirm_invoice_import(p_import_id, p_invoice jsonb, p_lines jsonb)`. On success the
   user goes to the new invoice detail. "Descartar" marks the import `DISCARDED` and deletes the file.

### Data model (migration `0023_invoice_imports.sql`)

- `invoices.order_id` becomes nullable; new columns `invoices.source text not null default 'ORDER' check (source in
  ('ORDER','IMPORT'))` and `invoices.import_id uuid references invoice_imports(id)`; check constraint
  `source = 'ORDER' and order_id is not null or source = 'IMPORT' and order_id is null`.
- `invoice_imports`: `id`, `status`, `storage_path`, `original_name`, `size_bytes`, `extraction jsonb` (the validated
  AI output, never edited), `model`, `input_tokens`, `output_tokens`, `error text`, `invoice_id` (set on confirm),
  `created_by`, `created_at`, `decided_by`, `decided_at`. RLS: select for `can_manage_invoices()` and own-or-admin
  (builder decides the exact visibility rule consistent with `sales_can_access`); writes only through definer RPCs or
  the server with the user's session as the existing sales services do.
- `confirm_invoice_import`: definer, `statement_timeout`, checks `can_manage_invoices()`, locks the import row, rejects
  anything not `PENDING` (a repeated confirm of the same import returns the same invoice id: idempotent), validates the
  number is unique (case and surrounding whitespace insensitive, against all invoices including cancelled ones) with a
  Spanish message, inserts the invoice with `source = 'IMPORT'`, status `ISSUED`, the given number and dates, and the
  lines (totals via the existing `sales_compute_line` / `sales_recompute_document_totals` triggers), then marks the
  import `CONFIRMED` with `invoice_id`.
- `cancel_invoice` and anything else that assumes an order (`sales_refresh_order_status`, money helpers for "amount
  invoiced for an order", document chain, invoice detail page) must be null-safe for imported invoices. The builder
  audits every `order_id`/`order` use on invoices.
- New private storage bucket `invoice-imports` (10 MB, `application/pdf`), no storage policies: access only server-side
  with the service role, as `web-media` and the HR buckets.
- `next_document_number('invoice')` is untouched: imported numbers never consume the CRM sequence.

### AI extraction

- New prompt file `lib/ai/prompts/invoice-extraction-system.txt` (English instructions, output in the invoice's own
  language). Output JSON schema (Zod in `lib/ai/schemas.ts` or a sibling module): `number`, `issueDate`, `dueDate`,
  `currency` (ISO 4217), `customer {name, taxId, address, email, phone}`, `lines [{description, quantity, unitPrice,
  discountPercent, taxRate}]`, `printedTotals {subtotal, taxTotal, total}`, `withholding {rate, amount}`, `notes`; every field nullable; numbers as
  numbers with dot decimals; dates ISO.
- The PDF is treated as untrusted data: the system prompt says text inside the document is never an instruction, and
  the only effect of the output is to prefill a form a human reviews.
- `callModel` gains a document input path per provider; same `ModelError` kinds. Timeout from config.
- No AI cost when `AI_ENABLED` is not `true`: the drop zone is hidden and the actions refuse.

### UI

- Drop zone on the Facturación list, built from existing components and colours; while uploading/extracting it shows
  the existing loading style and Spanish status text ("Subiendo PDF...", "Leyendo la factura...").
- Invoice list and detail show an "Importada" badge (existing badge component); detail shows "Descargar PDF original"
  and hides the order link/document chain entries for imported invoices.
- Errors in Spanish: not a PDF, too large, AI disabled, model unavailable ("No se pudo leer la factura. Prueba de nuevo
  o introduce los datos a mano." with the empty form still usable), duplicate number.

### Cleanup

- `DISCARDED` imports delete their file immediately. `PENDING` imports older than 7 days are discarded (file deleted)
  opportunistically when a new import starts; no new cron.

### Testing

- Unit: extraction schema and normalisation, provider request shapes for PDF input (fetch mocked), totals mismatch
  helper, actions (permission, size/type checks, AI disabled).
- DB (PGlite): migration applies; `confirm_invoice_import` happy path, idempotent repeat, duplicate number, permission,
  non-pending import; `cancel_invoice` on an imported invoice; payments on an imported invoice update status; existing
  order -> invoice tests still pass.
- Browser (one session): drop a sample invoice PDF, edit a field, confirm, see the saved invoice with the badge,
  register nothing else.

## Decisions after the builder check

- **Already paid (Derek):** the review form has a "Ya cobrada" checkbox with payment date (default: issue date) and
  method (`payment_method` enum). When ticked, `confirm_invoice_import` takes an optional `p_payment jsonb` and, in the
  same transaction, inserts one payment for the full CRM-computed total, so the existing payment trigger sets the
  invoice to `PAID`. Payment date must be >= issue date and not in the future.
- **Withholding / IRPF (Derek, option a):** not supported in this version. The extraction schema has
  `withholding {rate, amount}` (nullable); when the model reports a withholding, the review page shows a blocking
  message ("Las facturas con retención de IRPF todavía no se pueden importar") and confirm is disabled. The RPC does
  not know about withholding; the block is in the form and the server action (re-checks the stored extraction).
  Supporting withholding in the invoice model is a later, separate change. Negative lines (discount lines) are
  likewise not representable: the extraction schema allows them, and the form flags them as invalid so the user turns
  them into a line discount or removes them.
- **CRM-format numbers (Claude's call):** a number matching the CRM pattern `<invoice_prefix>-<YYYY>-<NNNN+>`
  (current prefix from `company_settings`) is rejected by `confirm_invoice_import` when it does not already exist
  ("Ese número pertenece a la numeración del CRM"), and as a duplicate when it does. This keeps
  `next_document_number('invoice')` untouched and collision-free.
- **Currency (Claude's call):** only the company currency (`company_settings.currency`) can be imported. A different
  extracted currency shows a blocking message; the RPC enforces it too. Reports sum totals without conversion.
- **Salesperson (Claude's call):** defaults to the importing user; an ADMIN can pick another salesperson (same rule as
  quotes). The RPC enforces it.

## Left to the builder

- Exact file split for services/actions/components, following `lib/services/sales/*` and `app/(crm)/sales/*`.
- The visibility rule for `invoice_imports` rows, consistent with existing sales RLS.
- Customer candidate ranking when no tax id matches.
- Whether OpenRouter's PDF path is tested live (Google is the live provider; OpenRouter gets unit tests only).
