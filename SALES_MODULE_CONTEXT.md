# Sales module - context

Handover document for the Tecnovia CRM Sales module (branch `feature/sales-module`, base v2.4.3).
It describes what exists in the code. When this file, the design spec
(`docs/superpowers/specs/2026-10-28-sales-module-design.md`) and the code disagree, the code and the newest
migration win. UI copy is Spanish (Spain); code, comments and docs are English.

The module closes the commercial chain:

```
Landing -> Request -> Opportunity -> Quote -> Sales order -> Invoice -> Payment
```

## 1. Architecture

- Stack: Next.js 14 App Router, TypeScript, Tailwind, Supabase (Postgres + RLS). No new UI kit, colours or fonts.
- Business logic lives in Postgres: `security definer` RPC functions plus triggers. Next.js server actions validate
  input with Zod (`lib/validations/sales.ts`), call the RPC through the session client and return an
  `ActionResult` (`{ ok: true, message, data? }` or `{ ok: false, message, fieldErrors? }`, `lib/sales/types.ts`) that the
  client turns into a toast.
- Sales code uses `createServerSupabaseClient()` (RLS applies) and `.rpc(...)`. The single sanctioned exception is
  `lib/services/sales/settings.ts`: the private `branding` bucket has no `storage.objects` policies, so the logo is uploaded,
  downloaded and signed with `createAdminClient()` (service-role key), always after an explicit check (`requireAdmin()` to
  upload, `requireSalesPermission()` to read). `SUPABASE_SERVICE_ROLE_KEY` stays server-only; no other sales code uses it.
- Every write to quotes, orders, invoices and payments goes through an RPC (there are no write policies on those tables).
- Every new SQL function sets `search_path = public` and `statement_timeout = '5s'` and raises Spanish user-facing
  errors with `errcode = 'P0001'`; the messages are surfaced to the user.
- Money is `numeric(12,2)` in Postgres with explicit `round(x, 2)`; quantities `numeric(12,3)`; rates `numeric(5,2)`.
  The browser uses `decimal.js` (`lib/sales/money.ts`) for live previews only; Postgres is the source of truth.
  A parity test keeps both calculations identical.
- Customers reuse `contacts` and `companies`. Documents store a customer snapshot (name, tax id, email, phone,
  address) so history survives edits. Lines store description, unit price, discount, tax rate and computed amounts,
  so product price changes never alter old documents.
- Commercial documents are never deleted: quotes/orders/invoices are cancelled, payments are voided.
- Types are hand-written in `lib/sales/types.ts` (Supabase clients stay `createClient<any>`).

Code layout:

```
supabase/migrations/0008_sales_module.sql      schema, RLS, triggers, RPCs, branding bucket
supabase/migrations/0009_invoice_idempotency.sql  invoices.request_id + create_invoice_from_order(…, p_request_id)
lib/sales/                 pure helpers: money, status (labels, derived states, transitions), permissions,
                           chain, attention, pending, report, customer-stats, params, logo, errors, types
lib/services/sales/        data access per area: quotes, orders, invoices, payments, products, customers
                           (+ customers-core), pending, reports, settings, search, related, pdf
lib/validations/sales.ts   Zod schemas
app/(crm)/sales/**         pages + actions.ts per area, PDF route handlers
app/(crm)/settings/**      "Datos de empresa" / "Ventas" sections (admin editable, others read-only)
app/(crm)/team/[id]/       "Permisos de ventas" form (admin)
app/api/sales/search/      GET ?type=customer|company|product|salesperson&q= (debounced autocomplete, max 10 rows)
components/sales/**        line editor, document chain, totals, forms, actions, charts, PDF templates
tests/                     Vitest unit tests and PGlite database tests
```

## 2. Tables and relations

New enums: `quote_status`, `sales_order_status`, `invoice_status`, `payment_method`.
New columns on `profiles`: `sales_enabled`, `can_view_costs`, `can_manage_invoices`, `can_manage_products`
(boolean, default false). Plus `request_id uuid` on `sales_quotes`, `payments` (0008) and `invoices` (0009).

```
requests --1:N-- opportunities --1:N-- sales_quotes --1:1-- sales_orders --1:N-- invoices --1:N-- payments
                                             |                  |                  |
                                   sales_quote_lines   sales_order_lines     invoice_lines
                                   (quote_id)          (order_id,            (invoice_id,
                                                        quote_line_id,        order_line_id)
                                                        quantity_invoiced)
contacts / companies ---- customer of quotes, orders, invoices (snapshot columns copied at creation)
profiles ---- salesperson_id, created_by on documents
products --N:1-- product_categories ;  lines.product_id -> products (set null)
company_settings (single row) ; document_sequences (series, year, last_number)
```

- `sales_orders.quote_id` is unique (one order per quote); `sales_quotes.opportunity_id` is 1:N.
- `invoices.amount_due` is a generated column `total - amount_paid`. `invoice_type` (`STANDARD`, `CREDIT_NOTE`,
  `DOWN_PAYMENT`) and `corrects_invoice_id` exist for the future; only `STANDARD` is produced.
- Views: `products_catalog` (products without `cost_price`, filtered by `can_sell()`), `salespeople`
  (id, names, email, role of admins and `sales_enabled` profiles, filtered by `can_sell()`). Services read
  salesperson names through `salespeople` because `profiles` RLS is self-or-admin and holds personal data.
- Triggers: line `before insert/update` computes line amounts; line `after insert/update/delete` recomputes the
  document header; `payments` trigger recomputes `invoices.amount_paid` and status.
- Private storage bucket `branding` holds the uploaded company logo.

Calculation per line: `gross = quantity * unit_price`; `line_discount = round(gross * discount_percent / 100, 2)`;
`line_subtotal = round(gross, 2) - line_discount`; `line_tax = round(line_subtotal * tax_rate / 100, 2)`;
`line_total = line_subtotal + line_tax`. Header: sums of the lines; `total = subtotal + tax_total`.

## 3. Routes

| Route | Content |
|---|---|
| `/sales` | Dashboard: KPIs, "Requiere tu atencion" (max 10), reports |
| `/sales/pending` | Grouped pending work, counters, filters in the query string |
| `/sales/quotes`, `/new`, `/[id]` | List, create (`?opportunityId=` preloads), record (+ edit form while DRAFT) |
| `/sales/quotes/[id]/pdf` | Quote PDF (`?inline=1` for preview) |
| `/sales/orders`, `/[id]`, `/[id]/invoice` | List, record with workflow buttons, invoice-from-order form |
| `/sales/invoices`, `/[id]`, `/[id]/pdf` | List, record (payments, cancel), invoice PDF |
| `/sales/invoices/import/[importId]` | Review of an invoice read from a PDF (drop zone on the invoices list) |
| `/sales/payments` | Payments list |
| `/sales/products`, `/new`, `/[id]` | Catalog, inline category creation, deactivate/reactivate |
| `/sales/customers`, `/customers/[kind]/[id]` | Customers (kind = `contact` or `company`) with sales totals and tabs |
| `/api/sales/search` | Autocomplete endpoint for the `RemoteSearchSelect` component |
| `/settings` | Company data and sales settings (numbering prefixes, validity, due days, tax rate, logo) |
| `/team/[id]` | "Permisos de ventas" (admin only) |

`/sales` is registered in `proxy.ts` (session required). The sidebar has a "Ventas" group whose items are
filtered by permission; an EMPLOYEE sees it only with `sales_enabled`. Requests, contacts and companies pages link to
quotes / customer records.

## 4. Permissions

Flags on `profiles`. ADMIN implicitly has all of them. Only an ADMIN can change them, in
`/team/[id]` under "Permisos de ventas" (server action + the existing `profiles_admin_update` policy).

| Flag | Effect |
|---|---|
| `sales_enabled` | Can use the module: create/edit own quotes, move orders, search customers/products, create customers from the autocomplete. Prerequisite for the other three. |
| `can_view_costs` | Sees `products.cost_price` (otherwise only `products_catalog`). |
| `can_manage_invoices` | Sees and acts on all quotes and orders, not only own: `sales_can_access` (0008) lets them edit, send, accept, confirm and cancel any quote and move or cancel any order. Also creates invoices, registers payments, sees invoices, payments and invoice-based figures. |
| `can_manage_products` | Creates/edits products and categories. Products have no DELETE policy: deactivate instead. |

SQL helpers (`can_sell()`, `can_view_costs()`, `can_manage_invoices()`, `can_manage_products()`) are `security definer`
and mirrored in TypeScript by `getSalesPermissions` / `requireSalesPermission` (`lib/sales/permissions.ts`).

Permission matrix (RLS):

| Table | SELECT | Writes |
|---|---|---|
| `company_settings` | `can_sell()` | admin |
| `document_sequences` | none | none (functions only) |
| `product_categories` | `can_sell()` | `can_manage_products()` |
| `products` | `can_view_costs()` or `can_manage_products()` | `can_manage_products()` |
| `products_catalog` (view) | `can_sell()` | - |
| `sales_quotes`, `sales_orders` (+ lines) | `can_sell()` and (own as salesperson or creator), or `can_manage_invoices()`; admin sees all | RPCs only |
| `invoices`, `invoice_lines`, `payments` | `can_manage_invoices()` | RPCs only |
| `contacts`, `companies` | existing admin policy + `can_sell()` | `can_sell()` may insert; update stays admin |
| `opportunities` | admin only (unchanged) | unchanged |

Other rules enforced inside RPCs: only an admin may set a salesperson other than themselves; `cancel_invoice` and
`void_payment` are ADMIN only; sellers who cannot read opportunities see no opportunity link or tab
(`DocumentChain` shows the level as present without a link, or muted "No disponible" / "Sin ...").
Sellers without `can_manage_invoices` only see quote/order based figures (customer stats are labelled "Total pedido").

## 5. Statuses and transitions

Labels and helpers are in `lib/sales/status.ts`; every status renders through `StatusBadge` (icon + text + colour).

### Quotes (`quote_status`)

`DRAFT -> SENT | CANCELLED`; `SENT -> DRAFT | ACCEPTED | REJECTED | CANCELLED`; `ACCEPTED -> CANCELLED`.
Rules (`set_quote_status`): sending needs at least one line; accepting an expired quote is rejected; a quote that already
has an order cannot be cancelled; only DRAFT quotes can be edited (`save_quote`). Marking SENT moves a linked opportunity
in `NEW`/`QUALIFIED` to `PROPOSITION`. `confirm_quote` requires ACCEPTED, locks the quote, creates the order with copied
lines (idempotent: a second call returns the same order) and marks the opportunity `WON` with `value = quote.total`.

### Orders (`sales_order_status`)

Created as `CONFIRMED` (DRAFT exists in the enum but is never persisted; `nextOrderStatuses(DRAFT)` is empty).
Manual flow is forward only: `CONFIRMED -> PROCESSING -> READY -> DELIVERED` (steps may be skipped).
`PARTIALLY_INVOICED` / `INVOICED` are set by invoicing; once invoicing started only the delivery can still be recorded and
it keeps the invoicing status. Delivering sets `delivered_at` and decrements `stock_quantity` of tracked products once.
Cancelling is allowed only when no non-cancelled invoice exists and restores stock if it was delivered.

### Invoices (`invoice_status`)

Created as `ISSUED` (or directly `PAID` when the total is 0; DRAFT is never persisted).
`payments` trigger: `amount_due = 0 -> PAID`, `0 < paid < total -> PARTIALLY_PAID`, otherwise `ISSUED`.
`cancel_invoice` (admin, reason required, only without non-voided payments) releases `quantity_invoiced` and recomputes the
order status. Registering a payment on a cancelled invoice or above `amount_due` is rejected; `void_payment` (admin, reason)
recomputes the invoice.

Imported invoices (migration 0023, `AI_DAILY_SALES_AGENT.md` section 19): an invoice manager drops a PDF, an AI extraction is
reviewed and `confirm_invoice_import` creates the invoice. `invoices.source` is `ORDER` (default, every invoice before 0023) or
`IMPORT`; `import_id` links the `invoice_imports` row (unique). `order_id` is now nullable, and a check constraint requires an order
for `ORDER` and none for `IMPORT`. An imported invoice keeps its original number (free text, unique ignoring case and spaces, never
in the CRM series, no sequence consumed), is always in the company currency and has no order chain or `quantity_invoiced`.
`cancel_invoice` skips the order bookkeeping when `order_id` is null. IRPF invoices are not importable yet.

### Derived states

`EXPIRED` (quote: stored `SENT` and `valid_until < today`) and `OVERDUE` (invoice: stored `ISSUED` or `PARTIALLY_PAID` and
`due_date < today`) are computed on read by `effectiveQuoteStatus` / `effectiveInvoiceStatus`; there is no cron, so stored
statuses stay truthful. "Today" is the Europe/Madrid business date (`madridToday()` in TypeScript, `sales_today()` in SQL),
because Supabase runs in UTC.

### Idempotency keys

A client-generated `request_id` makes retries, double clicks and two tabs safe:

- `sales_quotes.request_id`: `save_quote` (new quote) returns the quote already created with that key.
- `payments.request_id`: `register_payment(..., p_request_id)` returns the existing payment.
- `invoices.request_id` (0009): `create_invoice_from_order(..., p_request_id)` returns the invoice created with that key on the
  same order; the same key on another order raises. This matters for partial invoices, where remaining quantity would
  otherwise allow a duplicate.

All are unique partial indexes (`where request_id is not null`).

## 6. Numbering

`document_sequences(series, year, last_number)`, primary key `(series, year)`. `next_document_number(series)` upserts with a row
lock (`on conflict do update set last_number = last_number + 1`), so it is safe under concurrency and numbers are never reused.
Format: `Q-2026-0001`, `SO-2026-0001`, `INV-2026-0001` (series `quote|order|invoice`, 4-digit padding, grows past 9999).
Prefixes come from `company_settings` (`quote_prefix`, `order_prefix`, `invoice_prefix`, defaults Q / SO / INV). The year is the
Europe/Madrid business year. The function can only be called from other SQL functions (execute revoked from `authenticated`
and `service_role`).

## 7. Flows

1. Request -> opportunity (admin) -> "Crear presupuesto" (`/sales/quotes/new?opportunityId=`), or a quote created directly.
2. Quote: save as DRAFT, mark SENT, accept or reject; PDF download/preview at any state.
3. "Confirmar venta" (`confirm_quote`) creates the order; the opportunity becomes WON.
4. Order: PROCESSING -> READY -> DELIVERED (stock decrement), or cancel.
5. "Crear factura" (needs `can_manage_invoices`): per-line quantities (full or partial); issue date today, due date today +
   `invoice_due_days`; repeated invoices until nothing remains ("El pedido ya esta totalmente facturado").
6. "Registrar pago": amount defaults to the amount due; partial then final payment moves the invoice to PARTIALLY_PAID then PAID.
7. Admin can void a payment or cancel an invoice with a reason.
8. Every mutation: `SubmitButton` / pending flag disabled while the request runs -> `ActionResult` -> toast -> `router.refresh()` or
   `router.push()`. On React 18.3 `startTransition(async ...)` does not track awaited work, so client mutations use a `useState`
   pending flag. Record actions (quote, order, invoice, payment) share `components/sales/use-sales-mutation.ts`: `run(action,
   { onFieldErrors, onSuccess })` resolves true on success, so a `ConfirmDialog` stays open with its reason on failure;
   `onSuccess` (e.g. `router.push` after "Confirmar venta") replaces the refresh and keeps the action pending until the page changes.
   Cancelling a quote or order asks for an optional reason, stored by `set_quote_status` / `set_order_status` (`p_reason`).
   Shared status sets live in `lib/sales/status.ts` (`INVOICEABLE_ORDER_STATUSES`, `RECEIVABLE_INVOICE_STATUSES`,
   `openQuotesFilter(today)`); paged reads use `fetchAllPages` (`lib/services/sales/fetch-all.ts`).
9. Every record shows `DocumentChain`: Solicitud -> Oportunidad -> Presupuesto -> Pedido -> Factura(s).

Dashboard (`/sales`): KPIs (invoiced this month, open quotes, orders to invoice, receivable, overdue, average ticket, conversion,
open pipeline), "Requiere tu atencion" (overdue and partially paid invoices, quotes expiring in <= 7 days, expired quotes, orders
to invoice, opportunities without a quote, customers with >= 2 pending documents) and reports (sales per month, per salesperson,
top customers and products, collected vs pending). Data comes from the `sales_report(p_months)` RPC and the attention sources.

Pending work page (`/sales/pending`): groups for quotes, orders pending, to deliver, to invoice, invoices to collect, overdue, and
opportunities without quote; filters (salesperson, customer, dates at Europe/Madrid midnight, status, min/max amount) validated from
the query string.

### PDFs

`@react-pdf/renderer` 4.x templates (`components/sales/pdf/*`) rendered in route handlers
(`/sales/quotes/[id]/pdf`, `/sales/invoices/[id]/pdf`), permission-checked with the session client. `?inline=1` renders in the browser,
otherwise `attachment`; file name `<number>.pdf`. Contents: logo, company data, number, dates, salesperson, customer snapshot,
lines, tax breakdown per rate, "Base imponible", "Descuentos aplicados", IVA per rate, total, notes, terms, and the footer
"Documento comercial generado por Tecnovia CRM" (no fiscal-compliance claim).

- Logo: uploaded in `/settings` to the private `branding` bucket (max 1 MB). Only PNG and JPG are accepted
  (`lib/sales/logo.ts`) because react-pdf cannot embed WebP.
- Fallback logo: when no logo is uploaded, `public/brand/tecnovia-logo.png` is read with `fs` from `process.cwd()`. File tracing
  cannot detect that, so `next.config.js` lists it in `experimental.outputFileTracingIncludes` for both PDF routes (keys
  `/sales/quotes/*/pdf` and `/sales/invoices/*/pdf`) to bundle it into the serverless function. The settings form previews the
  same file as the current logo.
- `next.config.js` also sets `serverComponentsExternalPackages: ["@react-pdf/renderer"]` and `serverActions.bodySizeLimit: "2mb"`
  (the default 1 MB would reject a 1 MB logo before the action runs).

## 8. Migrations

Run in the Supabase SQL Editor, in this order, with role `postgres`:

1. `supabase/migrations/0008_sales_module.sql`
2. `supabase/migrations/0009_invoice_idempotency.sql`
3. `supabase/migrations/0010_restore_request_opportunity_triggers.sql` (restores the request -> opportunity triggers of 0004, which
   were missing in the live database; also aligns the contact and company of existing opportunities with their request, and does
   not recreate deleted opportunities)

0008 and 0009 are already applied in the current Supabase project (2026-10-28); 0010 must be run (2026-10-29). Procedure for any other environment:

1. Take a backup first (Supabase backup / `pg_dump`).
2. Dry run: paste the file between `begin;` and `rollback;` and confirm it completes without errors.
3. Run the real file (no `begin/rollback`). Both are idempotent (`if not exists`, `create or replace`, `drop policy if exists`) and end
   with `notify pgrst, 'reload schema';`.
4. If 0008 is ever re-run, re-run 0009 afterwards: 0008 recreates the 5-argument `create_invoice_from_order` overload, which
   0009 drops and replaces.

Migrations 0001-0007 are untouched (0010 restores objects from 0004 without editing it). The migrations are additive. Sequences consumed by tests or experiments are not rolled back
(numbers are never reused by design).

## 9. Testing

`npm test` runs `vitest run` (no watch mode). Config: `vitest.config.mts`, `include: tests/**/*.test.ts`, `testTimeout: 30000`,
`hookTimeout: 60000` (each database test file boots PGlite and applies migrations 0001-0009 in `beforeAll`, which is slow under
parallel workers; the default 10 s fails on slower machines).

- `tests/db/*`: PGlite (in-process Postgres) with a stub of Supabase (`tests/db/supabase-stub.sql`: `auth.users`, `auth.uid()` from a
  setting, `authenticated`/`anon` roles, `storage` tables). `harness.ts` runs `as(userId, fn)` committing on success and rolling
  back on error. Covered: existing migrations still apply, numbering and concurrency, line/header calculation, JS/SQL money parity,
  quote/order/invoice RPCs and transitions, expired quote rejection, double `confirm_quote`, partial and full invoicing, payments
  and overpayment, cancelled invoices, idempotency keys, catalog and cost hiding, customer quick-create race, RLS per role.
- `tests/unit/*`: money, params, status, validations, chain, attention/dashboard, pending filters, customer stats, line editor
  state, quote form input, PDF generation.

Not covered (be aware): no browser or E2E automation; PGlite is not Supabase, so PostgREST behaviour (embeds, anti-joins, URL
length) is only verified by hand in the browser; service-layer queries are mostly untested; nothing tests Vercel tracing of the
fallback logo (verify a PDF in production). Release gate used on every task: `npm test`, `npx tsc --noEmit`, `npm run build`.

## 10. Decisions

From the design spec:

- Logic in Postgres RPC + triggers, server actions only validate and call; RLS always applies.
- `numeric` money with explicit rounding; `decimal.js` for previews only.
- Reuse `contacts` and `companies`; document snapshots; lines keep historical prices.
- Numbering from `document_sequences` with row lock, never `COUNT(*)+1`.
- `EXPIRED` / `OVERDUE` derived on read; documents cancelled, payments voided.
- `@react-pdf/renderer` in route handlers; `RemoteSearchSelect` + `/api/sales/search` for autocomplete; small SVG/CSS charts
  without a dependency; hand-written types.

Rulings taken during implementation (progress log):

- `public.salespeople` view for salesperson names/search: `profiles` RLS is self-or-admin and holds personal data, so it was not widened.
- Sellers (non-admin) do not see opportunities (spec keeps them admin-only); the opportunity link shows only when readable and quote
  creation from an opportunity stays an admin path.
- Test harness `as()` commits on success, rolls back on error; `withRollback` always rolls back.
- `findOrCreateContact(port, input)` in `customers-core.ts` takes a port (Supabase in the app, PGlite in tests).
- `vitest.config.mts` (not `.ts`) to avoid the ESM/CJS warning; commit trailers name the model that wrote the commit.
- Business dates use Europe/Madrid via `sales_today()`.
- Zero-total invoices are created directly as `PAID`.
- `void_payment` and `cancel_invoice` lock the invoice row before touching payments.
- Idempotency keys on quotes, payments (0008) and invoices (0009; 0008 was already applied so a new migration was added).
- `parseDecimal` follows the Spanish convention: `1.250` (dots, no comma, groups of three) is 1250; any other single dot is decimal;
  with a comma, dots are thousands. Inputs show "Usa coma para decimales". Avoids silent 1000x errors.
- `nextOrderStatuses(DRAFT)` is empty: orders are created CONFIRMED.
- Fallback logo from `public/brand/tecnovia-logo.png`, bundled with `outputFileTracingIncludes`; logos restricted to PNG/JPG.
- `DocumentChain` always renders five levels; unreadable existing levels show "Vinculada", unreadable-for-user levels "No disponible",
  missing ones "Sin <nivel>".
- `vitest` `hookTimeout: 60000` (PGlite setup applies 0001-0009 per file); a migrated-snapshot cache was deferred.
- Customer stats: with `can_manage_invoices` use invoice totals (sold, pending, average, last purchase); without, use non-cancelled
  order totals ("Total pedido") and hide "Pendiente de cobro".
- Dashboard attention gains the kind `CUSTOMER_PENDING` (>= 2 pending documents, lowest priority; a document with both a contact
  and a company counts for each, like the customer list); capped sources are queried separately so a 100-row cap cannot hide
  higher priority items.
- Pending page: amount filter on "Pendientes de facturar" uses the unbilled value; salesperson filter applies to opportunities via
  `owner_id`; date bounds at Europe/Madrid midnight; delivery group uses an explicit status list.

## 11. Pending work

Out of scope for this MVP (the structure allows them):

- POS / tickets and cash register; returns and credit notes (`invoice_type`, `corrects_invoice_id` already exist); down payments.
- Suppliers and purchases; stock movements and multi-warehouse (stock is only decremented on delivery).
- Loyalty and promotions.
- Sending email (no production SMTP yet); documents are downloaded as PDF.
- Multi-currency conversion (EUR only; `currency` is stored but the schema accepts EUR).
- Fiscal compliance (VeriFactu / TicketBAI); PDFs make no such claim.
- AI agents (section 12), which need an `audit_log` table first.
- Optional: regenerate `database.types.ts` (needs Supabase CLI access); SQL aggregates for the pending page and customer list;
  downscale the 374 KB fallback logo.
- SQL guard against re-sending an expired quote (a draft reopened from an expired quote and sent with the old `valid_until`): needs a
  new migration 0011 in `set_quote_status`. Today only the UI blocks it ("Marcar como enviado" is disabled with
  "Actualiza «Válido hasta» antes de enviarlo.").

## 12. Known issues

- The live database was missing the request -> opportunity triggers of 0004 (`requests_create_opportunity`,
  `requests_sync_opportunity`), so new public requests got no opportunity and linking a contact did not update it. Fixed by
  migration 0010 (pending to run in Supabase). Requests created while the triggers were missing keep no opportunity (not
  backfilled, so deliberate deletions are not undone); an admin can create one with the "Restaurar oportunidad" button on the request record (`/requests/[id]`, section "Oportunidad fuera del pipeline").
- `sales_report` mixes `now()` and `sales_today()` for its 12-month windows (minor boundary differences around midnight).
- `register_payment` idempotency can return the id of a voided payment and ignores who the caller is; the same key racing on two
  different invoices surfaces a raw unique-violation error.
- Stock restore on cancelling a delivered order uses the product's current `track_stock` flag.
- The `orders_to_invoice` KPI from `sales_report` is defined as `status not in (CANCELLED, INVOICED)` while the attention list, the
  pending page and the orders "Por facturar" filter use `INVOICEABLE_ORDER_STATUSES` (plus "some line has quantity left"
  for attention and pending). DRAFT is never stored and INVOICED is set exactly when nothing remains, so the definitions differ but
  the result is the same.
- List pages (`listQuotes`, `listOrders`, `listInvoices`, `listPayments`, `listProducts`) are not paginated: PostgREST caps each
  response at 1000 rows, so older rows silently drop out past that.
- Customer stats and `listCustomers` scan documents on each request; `contact_id.in(...)` URLs get long for companies with about 200+ contacts.
- Pending page loads everything and aggregates in memory; no service-level query tests. The "Oportunidades sin presupuesto" group relies
  on a PostgREST anti-join (`sales_quotes!left(id)` + `is(sales_quotes, null)`) and two stacked `.or()` filters: verify it in the browser.
- Same-key retry after edits returns the earlier quote (idempotency wins over the edited form values).
- Dashboard customer counts are best effort above the source limit; customer items rarely show on busy dashboards (limit 10).
- `sales-permissions-form` gives no toast/`ActionResult` feedback (matches the older team forms).
- Logo: bucket has no `allowed_mime_types` / `file_size_limit` (checked in the app only); the form's accept list/help text is not derived
  from `LOGO_EXTENSIONS`.
- The product 23505 message is not field specific; `CREDIT_NOTE` / `DOWN_PAYMENT` PDF titles are latent.
- Combobox details: the create row can look selected while loading; quick-create Enter ignores IME composition; the
  `RemoteSearchSelect` status messages ("Buscando…", "Sin resultados") are live regions mounted conditionally, so some screen readers
  do not announce them.
- Quote line errors are keyed by line index (`lines.0.quantity`): after reordering lines they point at the wrong line until the next submit.
- `/sales/pending` amounts mean different things per group: quote and order totals, the unbilled value for "Pendientes de facturar",
  the amount due for invoices and the opportunity value; the min/max filter applies to the amount shown.
- `vitest.config.mts` is not covered by the `tsc` include.

## 13. AI agents analysis (section 41)

The only AI agent implemented is the read-only daily sales briefing for admins (see `AI_DAILY_SALES_AGENT.md`); none of the agents
below is implemented. Every agent below only proposes actions: anything that sends a message, changes an amount or changes a
status needs human approval. An `audit_log` table (who or which agent proposed what, on which record, with which data, who approved,
when, result) is a prerequisite and does not exist yet. Agents should read through the same RLS-protected session client, with the
permissions of the person they work for, never with the service role.

### Quote follow-up agent

- OBJECTIVE: raise the acceptance rate by following up SENT quotes before they expire.
- DATA: `sales_quotes` (status, valid_until, total, sent_at), customer snapshot, linked opportunity, previous follow-ups.
- TRIGGER: daily schedule; quotes SENT with `valid_until` within 7 days or already expired.
- ACTION: draft a reminder message and propose a task or an extension of `valid_until` (new draft/duplicate, not an edit of a sent quote).
- AUTONOMY: proposes only; creates drafts and tasks at most.
- CONFIRMATION: a salesperson approves each message and any date or status change.
- AUDIT: log proposal, draft text, approver, outcome in `audit_log`.
- RISK: nagging a customer who already decided elsewhere; wrong tone or data in the draft; sending twice. Mitigate with a follow-up cap and "last contact" check.

### Collections agent

- OBJECTIVE: reduce days-to-collect on overdue and partially paid invoices.
- DATA: `invoices` (effective OVERDUE, amount_due, due_date), `payments`, customer contact data, past reminders.
- TRIGGER: daily schedule; invoice becomes overdue, then at fixed intervals.
- ACTION: draft reminder messages (escalating tone) and a prioritised collection list; never registers or voids payments.
- AUTONOMY: proposes drafts only.
- CONFIRMATION: a user with `can_manage_invoices` approves every message; payments are only registered by humans.
- AUDIT: log invoice, amount due, draft, approver, sent time and outcome.
- RISK: reminding an already-paid customer (payment registered late), wrong amounts, legal/tone issues, disclosing data to the wrong recipient.

### Lead-to-quote agent

- OBJECTIVE: shorten the time from a new request to a first quote.
- DATA: `requests` (message, contact), `opportunities`, catalog (`products_catalog`), previous quotes for similar requests.
- TRIGGER: a new request or opportunity is created.
- ACTION: suggest quote lines from the catalog (product, quantity, price) as a draft proposal pre-filling `/sales/quotes/new`.
- AUTONOMY: proposes lines only; does not create or send a quote.
- CONFIRMATION: the salesperson reviews and saves the draft; sending stays manual.
- AUDIT: log request, suggested lines, what was accepted or edited.
- RISK: wrong products or prices, misreading the request, injection through free-text request content (treat it as untrusted input).

### Stock replenishment agent

- OBJECTIVE: avoid stock-outs of tracked products.
- DATA: `products` (stock_quantity, minimum_stock, track_stock, active), sales history from order/invoice lines.
- TRIGGER: daily schedule or after an order is delivered (stock decrement).
- ACTION: list products at or below minimum with a suggested reorder quantity; no purchase module exists yet, so the output is a report.
- AUTONOMY: proposes only.
- CONFIRMATION: a user with `can_manage_products` approves any change to stock or minimums.
- AUDIT: log the suggestion, data window used and decision.
- RISK: stock figures are only decremented on delivery (no movements), so suggestions may be wrong; seasonal demand not modelled.

### Data hygiene agent

- OBJECTIVE: keep contacts and companies free of duplicates and gaps.
- DATA: `contacts` and `companies` (normalized email and name, tax id, phones), linked documents.
- TRIGGER: weekly schedule and after customer quick-create.
- ACTION: propose duplicate pairs and merges; propose missing tax id/email on customers with documents.
- AUTONOMY: proposes only; never merges or deletes (documents keep snapshots, but links must stay valid).
- CONFIRMATION: an admin approves every merge or edit (updates to contacts and companies are admin-only).
- AUDIT: log candidate pair, evidence, approver, the exact change applied.
- RISK: false-positive merges are hard to undo and can mix customer histories and personal data.

### Sales insights agent

- OBJECTIVE: give management a weekly understanding of what changed and what needs attention.
- DATA: `sales_report` output, attention items, quote/order/invoice trends, top customers and products.
- TRIGGER: weekly schedule (Monday morning) or on demand.
- ACTION: write a short summary with anomalies and suggested next steps, scoped to the requester's permissions.
- AUTONOMY: read-only; produces text and no changes.
- CONFIRMATION: not needed for reading; any follow-up action goes through the other agents or a human.
- AUDIT: log the data snapshot reference, the generated summary and who received it.
- RISK: wrong or hallucinated figures; leaking invoice-based figures to users without `can_manage_invoices` (generate per user, from RLS-filtered data).
