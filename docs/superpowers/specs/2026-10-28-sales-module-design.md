# Sales module — design spec

Date: 2026-10-28 · Branch: `feature/sales-module` · Base: v2.4.3 (`main` @ 7769352)

Source requirements: `Objetivo CRM.md` (sections §1–§42) and `Tecnovia_CRM_Contexto_Tecnico_Funcional.docx`.
When this spec and the code disagree, the code and newest migrations win.

## 1. Goal

Add a retail-oriented Sales module that feels native to Tecnovia and closes the commercial chain:

```
Landing → Request → Opportunity → Quote → Sales order → Invoice → Payment
```

Every level links backwards and forwards. Done means the 20-step flow in §35 of the objective works end to end
against the Supabase project configured in `.env.local`.

Non-goals for this MVP (structure must allow them later): POS/tickets, cash register, returns/credit notes,
down payments, suppliers/purchases, stock movements and multi-warehouse, loyalty/promotions, sending email
(no production SMTP yet), multi-currency conversion, fiscal-compliance claims (VeriFactu/TicketBAI).

## 2. Architecture decisions

| Decision | Choice | Why |
|---|---|---|
| Business logic location | Postgres functions (RPC) + triggers; Next server actions validate with Zod and call RPCs | Atomic conversions, concurrency-safe numbering, duplicate protection, RLS always applies |
| Money | `numeric` in Postgres with explicit `round(x, 2)`; UI preview with `decimal.js` | No naive JS floats; Postgres is the source of truth |
| Customers | Reuse `contacts` + `companies`; documents store a customer snapshot | No second customer system; history survives edits/deletes |
| Historical lines | Every line stores description, unit price, discount, tax rate and computed amounts | Product price changes never alter old documents |
| Numbering | `document_sequences(series, year, last_number)` + `next_document_number()` with row lock | No `COUNT(*)+1`; safe under concurrency; numbers never reused |
| Derived states | `EXPIRED` (quote) and `OVERDUE` (invoice) computed on read from dates | No cron available; stored statuses stay truthful |
| Deletion | Commercial documents are cancelled, never physically deleted; payments are voided | Traceability |
| PDF | `@react-pdf/renderer` 4.x in a route handler | Real PDF download, works on Vercel, React 18 compatible |
| Autocomplete | New `RemoteSearchSelect` hitting `/api/sales/search` (debounced, max 10 rows) | No selects with hundreds of rows; existing `SearchSelect` untouched |
| Charts | Small SVG/CSS components using existing tokens | Few simple charts; no new dependency |
| Types | Hand-written types in `lib/sales/types.ts` (clients stay `createClient<any>`) | Regenerating `database.types.ts` needs Supabase CLI access; out of scope |
| Timeouts | Every new SQL function declares `set statement_timeout = '5s'` | Production rule: every query has a time limit |

## 3. Data model — migration `supabase/migrations/0008_sales_module.sql`

Idempotent where reasonable (`if not exists`, `create or replace`, `drop policy if exists`). Ends with
`notify pgrst, 'reload schema';`. Never edits 0001–0007.

### 3.1 Enums

- `quote_status`: `DRAFT, SENT, ACCEPTED, REJECTED, EXPIRED, CANCELLED`
- `sales_order_status`: `DRAFT, CONFIRMED, PROCESSING, READY, DELIVERED, PARTIALLY_INVOICED, INVOICED, CANCELLED`
- `invoice_status`: `DRAFT, ISSUED, PARTIALLY_PAID, PAID, OVERDUE, CANCELLED`
- `payment_method`: `CASH, CARD, TRANSFER, OTHER`

### 3.2 Permissions on `profiles`

New boolean columns, default `false`: `sales_enabled`, `can_view_costs`, `can_manage_invoices`, `can_manage_products`.
Roles stay `ADMIN | EMPLOYEE`; ADMIN implicitly has every flag.

SQL helpers (`security definer`, `stable`, `search_path = public`), granted to `authenticated`:

- `can_sell()` → admin or `sales_enabled`
- `can_view_costs()` → admin or (`sales_enabled` and `can_view_costs`)
- `can_manage_invoices()` → admin or (`sales_enabled` and `can_manage_invoices`)
- `can_manage_products()` → admin or (`sales_enabled` and `can_manage_products`)

Only ADMIN can change these flags (existing `profiles_admin_update` policy + server action on `/team/[id]`).

### 3.3 Tables

**`company_settings`** — single row (`id boolean primary key default true check (id)`):
`trade_name, legal_name, tax_id, address, city, postal_code, country, email, phone, logo_storage_path,
quote_validity_days int default 30, invoice_due_days int default 30, default_tax_rate numeric(5,2) default 21,
currency text default 'EUR', quote_prefix text default 'Q', order_prefix text default 'SO',
invoice_prefix text default 'INV', updated_at`. Seeded with one row. Logo in new private bucket `branding`.

**`document_sequences`** — `series text` (`quote|order|invoice`), `year int`, `last_number int`, PK `(series, year)`.
`next_document_number(p_series text) returns text`: upserts the row with `on conflict do update set last_number = last_number + 1 returning`,
reads the prefix from `company_settings`, returns e.g. `Q-2026-0001` (4-digit pad, grows past 9999). Only callable from other SQL functions (execute revoked from `authenticated`).

**`product_categories`** — `id, name (unique, case-insensitive), description, created_at`.

**`products`** — `id, name, description, sku, barcode, category_id → product_categories (set null), sale_price numeric(12,2) ≥0,
cost_price numeric(12,2) ≥0 null, tax_rate numeric(5,2) 0–100, stock_quantity numeric(12,3) default 0, minimum_stock numeric(12,3) default 0,
track_stock boolean default true, active boolean default true, created_at, updated_at`.
Unique partial indexes on `lower(sku)` and `barcode` where not null. Trigram-free search index: `lower(name)` btree + `sku` + `barcode`.

**`products_catalog`** view — every product column except `cost_price`, filtered by `can_sell()`. Used by sellers without cost permission.

**Shared document columns** (quotes, orders, invoices):
`number text unique not null, contact_id → contacts (set null), company_id → companies (set null),
customer_name, customer_tax_id, customer_email, customer_phone, customer_address (snapshot text),
salesperson_id → profiles (set null), currency text default 'EUR', subtotal, discount_total, tax_total, total numeric(12,2) default 0,
notes, created_by → profiles, created_at, updated_at, cancelled_at, cancelled_by, cancel_reason`.
Check: `contact_id is not null or company_id is not null or customer_name is not null`.

**`sales_quotes`** — shared columns + `opportunity_id → opportunities (set null), status quote_status default 'DRAFT', quote_date date default current_date,
valid_until date not null, terms text, sent_at, accepted_at, rejected_at`.
1:N with opportunities (no unique on `opportunity_id`).

**`sales_orders`** — shared columns + `quote_id → sales_quotes (restrict) unique, opportunity_id (set null), status sales_order_status default 'CONFIRMED',
order_date date default current_date, delivered_at timestamptz`.

**`invoices`** — shared columns + `order_id → sales_orders (restrict), status invoice_status default 'ISSUED', issue_date date default current_date,
due_date date not null, amount_paid numeric(12,2) default 0, amount_due numeric(12,2) generated always as (total - amount_paid) stored`.
Future-ready columns: `invoice_type text default 'STANDARD' check in ('STANDARD','CREDIT_NOTE','DOWN_PAYMENT')`, `corrects_invoice_id → invoices`.

**Line tables** `sales_quote_lines`, `sales_order_lines`, `invoice_lines`:
`id, <parent>_id (cascade), position int, product_id → products (set null), description text not null,
quantity numeric(12,3) > 0, unit_price numeric(12,2) ≥ 0, discount_percent numeric(5,2) 0–100 default 0, tax_rate numeric(5,2) 0–100,
line_subtotal, line_discount, line_tax, line_total numeric(12,2)`.
`sales_order_lines` adds `quote_line_id`, `quantity_invoiced numeric(12,3) default 0`.
`invoice_lines` adds `order_line_id → sales_order_lines`.

**`payments`** — `id, invoice_id → invoices (restrict), amount numeric(12,2) > 0, payment_date date default current_date,
payment_method payment_method, reference, notes, created_by, created_at, voided_at, voided_by, void_reason`.

Indexes: every FK, `(status, <date>)` on each document table, `salesperson_id`, `contact_id`, `company_id`, `opportunity_id`.

### 3.4 Calculations (triggers)

Line `before insert or update` trigger:

```
gross          = quantity * unit_price
line_discount  = round(gross * discount_percent / 100, 2)
line_subtotal  = round(gross, 2) - line_discount        -- taxable base
line_tax       = round(line_subtotal * tax_rate / 100, 2)
line_total     = line_subtotal + line_tax
```

Line `after insert/update/delete` trigger recomputes the parent header:
`subtotal = Σ line_subtotal`, `discount_total = Σ line_discount`, `tax_total = Σ line_tax`, `total = subtotal + tax_total`.
`decimal.js` reproduces the same formula client-side for the live preview only.

### 3.5 RPC functions (`security definer`, permission checks inside, `statement_timeout 5s`)

| Function | Behaviour |
|---|---|
| `save_quote(p_quote jsonb, p_lines jsonb) → uuid` | Insert (assigns number) or update a `DRAFT` quote; replaces lines atomically; fills defaults (date today, `valid_until = today + quote_validity_days`, salesperson = caller); copies customer snapshot from contact/company. Rejects non-DRAFT edits and empty line sets on send. |
| `set_quote_status(p_quote_id, p_status) → void` | Allowed transitions: DRAFT→SENT (needs ≥1 line), SENT→DRAFT, SENT→ACCEPTED/REJECTED, DRAFT/SENT/ACCEPTED→CANCELLED. Expired quotes (SENT and `valid_until < today`) cannot be accepted. On SENT the linked opportunity moves to `PROPOSITION` if it is `NEW`/`QUALIFIED`. |
| `confirm_quote(p_quote_id) → uuid` | Locks the quote row (`for update`). If an order already exists for it, returns that order id (idempotent). Requires `ACCEPTED`. Creates the order + copies lines, marks opportunity `WON` with `value = quote.total`. |
| `set_order_status(p_order_id, p_status) → void` | Manual workflow CONFIRMED→PROCESSING→READY→DELIVERED. DELIVERED sets `delivered_at` and decrements `stock_quantity` of tracked products once. Cancel only if no non-cancelled invoice exists; restores stock if delivered. |
| `create_invoice_from_order(p_order_id, p_lines jsonb, p_issue_date, p_due_date, p_notes) → uuid` | Requires `can_manage_invoices()`. Locks the order. `p_lines` = `[{order_line_id, quantity}]`; each quantity ≤ remaining (`quantity - quantity_invoiced`). Rejects when nothing remains ("El pedido ya está totalmente facturado"). Copies line snapshots, bumps `quantity_invoiced`, sets order `PARTIALLY_INVOICED` or `INVOICED`. |
| `cancel_invoice(p_invoice_id, p_reason) → void` | ADMIN only. Only if no non-voided payments. Releases `quantity_invoiced` and recomputes order status. |
| `register_payment(p_invoice_id, p_amount, p_date, p_method, p_reference, p_notes) → uuid` | Requires `can_manage_invoices()`. Locks the invoice. Rejects cancelled/paid invoices and `amount > amount_due` ("El pago supera el importe pendiente (600,00 €)"). |
| `void_payment(p_payment_id, p_reason) → void` | ADMIN only. Sets `voided_at`; status recomputed. |
| `sales_report(p_months int default 12) → jsonb` | Dashboard aggregates (see §6). Sellers without invoice permission get only their own quotes/orders figures. |

A trigger on `payments` (insert/update) recomputes `invoices.amount_paid` from non-voided payments and sets
`status` to `PAID` (`amount_due = 0`), `PARTIALLY_PAID` (`0 < paid < total`) or `ISSUED`.

### 3.6 RLS matrix (every new table has RLS enabled)

| Table | SELECT | INSERT / UPDATE / DELETE |
|---|---|---|
| `company_settings` | `can_sell()` | admin |
| `document_sequences` | none (functions only) | none |
| `product_categories` | `can_sell()` | `can_manage_products()` (no delete if referenced → set null) |
| `products` | `can_view_costs() or can_manage_products()` | `can_manage_products()`; no DELETE policy (deactivate instead) |
| `products_catalog` (view) | `can_sell()` | — |
| `sales_quotes` (+ lines) | admin, or `can_sell()` and `salesperson_id = auth.uid()` or `created_by = auth.uid()`, or `can_manage_invoices()` | writes only via RPCs (no direct write policies) |
| `sales_orders` (+ lines) | same as quotes | RPCs only |
| `invoices` (+ lines), `payments` | `can_manage_invoices()` | RPCs only |
| `contacts`, `companies` | existing admin policy + new `can_sell()` select | new `can_sell()` insert (create customer from autocomplete); update stays admin |
| `opportunities` | existing admin policy (unchanged) | unchanged |

`SUPABASE_SERVICE_ROLE_KEY` stays server-only. Sales services use the session client (RLS) and RPCs. The single exception is the private `branding` bucket (no `storage.objects` policies): `lib/services/sales/settings.ts` uploads, downloads and signs the logo with the admin client, always after `requireAdmin()` (upload) or `requireSalesPermission()` (read).

## 4. Application structure

```
lib/sales/types.ts              Row types and status unions
lib/sales/money.ts              decimal.js line/total calculation + formatMoney()
lib/sales/status.ts             Labels/derived status (EXPIRED, OVERDUE) + allowed actions per status
lib/sales/permissions.ts        getSalesPermissions(profile), requireSalesPermission(flag)
lib/validations/sales.ts        Zod schemas: product, category, quote+lines, invoice creation, payment, settings
lib/services/sales/*.ts         settings, products, quotes, orders, invoices, payments, customers, pending, reports, search
app/api/sales/search/route.ts   GET ?type=customer|company|product|salesperson&q=
app/(crm)/sales/**              pages + actions.ts per area (same pattern as existing modules)
app/(crm)/sales/quotes/[id]/pdf/route.ts, app/(crm)/sales/invoices/[id]/pdf/route.ts
components/sales/*              line-editor, document-chain, document-header, status helpers, pdf templates, charts
components/forms/remote-search-select.tsx
```

Modified existing code:

- `components/layout/sidebar.tsx`, `crm-shell.tsx`, `app/(crm)/layout.tsx`: pass sales permissions; new **Ventas** group
  (Resumen, Presupuestos, Pedidos, Facturas, Pagos, Productos, Clientes, Pendientes), items filtered by permission; EMPLOYEE nav gains it when `sales_enabled`.
- `lib/auth.ts`: `CurrentProfile` gains the four flags.
- `middleware.ts`: add `/sales` (and the missing `/attendance`, `/onboarding`, `/evaluations`, `/admissions`, flagged in the docx).
- `components/ui/badge.tsx`: add labels/icons for new statuses (SENT, EXPIRED, CONFIRMED, PROCESSING, READY, DELIVERED, PARTIALLY_INVOICED, INVOICED, ISSUED, PARTIALLY_PAID, PAID). Existing keys keep their current labels.
- `app/(crm)/requests/[id]/page.tsx`: opportunity panel gains "Crear presupuesto" and a list of linked quotes (number, status, total, link).
- `app/(crm)/contacts/[id]/page.tsx`, `companies/[id]/page.tsx`: link "Ver ficha comercial" → `/sales/customers/...`.
- `app/(crm)/team/[id]/page.tsx` + actions: "Permisos de ventas" section (admin).
- `app/(crm)/settings/page.tsx`: sections "Datos de empresa" and "Ventas" (admin editable, others read-only).
- `next.config.js`: `experimental.serverComponentsExternalPackages: ["@react-pdf/renderer"]`.

New dependencies: `@react-pdf/renderer`, `decimal.js`. Dev: `vitest`, `@electric-sql/pglite`.

## 5. Screens and flows

Patterns: list, record, form, dashboard. Visible labels, `*` on required fields, placeholders only as examples,
errors next to the field, icon+text+colour statuses, explanatory empty states, `ConfirmDialog` for destructive actions,
one primary action per screen, danger actions separated.

| Route | Pattern | Key content |
|---|---|---|
| `/sales` | Dashboard | KPIs, "Requiere tu atención", reports |
| `/sales/pending` | Grouped list | Quotes pending, orders pending, to deliver, to invoice, invoices to collect, overdue, opportunities without quote; counters; filters (salesperson, customer, date range, status, min/max amount) in the query string |
| `/sales/quotes` | List | Search by number/customer, status filter, totals |
| `/sales/quotes/new` | Form | `?opportunityId=` preloads customer, company, salesperson, opportunity title in notes |
| `/sales/quotes/[id]` | Record (+ edit form in DRAFT) | Header, chain, lines, totals, actions by status: Guardar, Marcar como enviado, Aceptar, Rechazar, Confirmar venta, Cancelar, Descargar PDF, Vista previa |
| `/sales/orders`, `/sales/orders/[id]` | List / Record | Status workflow buttons, delivered flag, invoiced progress, "Crear factura" |
| `/sales/orders/[id]/invoice` | Form | Preloaded with remaining quantities per line; issue date today; due date today + `invoice_due_days` |
| `/sales/invoices`, `/sales/invoices/[id]` | List / Record | Paid/pending, payments list, "Registrar pago" (amount defaults to pending), cancel (admin), PDF |
| `/sales/payments` | List | Date, invoice, customer, method, amount, voided marker |
| `/sales/products`, `/new`, `/[id]` | List / Form | Search name/SKU/barcode, category filter, active filter, low-stock marker, deactivate/reactivate; cost column only with permission; inline category creation |
| `/sales/customers` | List | Contacts and companies with sales totals |
| `/sales/customers/contact/[id]`, `/sales/customers/company/[id]` | Record with tabs | Resumen, Oportunidades, Presupuestos, Pedidos, Facturas, Pagos, Notas; stats: total sold, pending collection, open quotes, last purchase, average ticket |

`DocumentChain` component renders the traceability row on every record:
`Solicitud → Oportunidad → Presupuesto → Pedido → Factura(s)` with links for the levels that exist.

Feedback rule for every mutation: client form with `useTransition`/`SubmitButton` disabled while pending →
server action returns `{ ok, message, id?, fieldErrors? }` → `toast.success("✓ Presupuesto Q-2026-0001 guardado")` →
`router.refresh()` or `router.push()` to the record → form reset. Real error messages from Postgres `raise exception`
are surfaced (mapped to Spanish), never swallowed behind a generic text.

Defaults: line quantity 1; quote date today; validity from settings; product selection fills description,
`sale_price`, `tax_rate` (editable); invoice date today; payment amount = amount due.

## 6. Dashboard and reports (`/sales`)

Each widget answers one §40 question.

- KPI row: Facturado este mes · Presupuestos abiertos (count + value) · Pedidos por facturar (count + value) ·
  Pendiente de cobro (count + value) · Facturas vencidas (count + value) · Ticket medio (invoiced total / invoices, last 12 months) ·
  Conversión (accepted / sent in the last 12 months) · Pipeline abierto (open opportunities value).
- "Requiere tu atención" (max 10, by urgency, each links to the record): overdue invoices, partially paid invoices,
  quotes expiring in ≤7 days, expired quotes, orders not invoiced, opportunities without a quote, customers with pending documents.
- Reports: sales per month (12 bars), sales per salesperson, top customers, top products (by quantity and revenue),
  collected vs pending, quote conversion. Sellers without invoice permission see only quote/order based figures.

## 7. PDFs

`@react-pdf/renderer` templates for quote and invoice: logo + company data from `company_settings`, number, dates
(quote: date + valid until; invoice: issue + due + payment status), salesperson, customer snapshot, lines
(description, quantity, unit price, discount, tax, amount), tax breakdown by rate, subtotal, discount, tax, total, notes, terms.
Footer: "Documento comercial generado por Tecnovia CRM". No fiscal-compliance claim.
Route handlers check permissions through the session client; `?inline=1` renders in the browser (preview), otherwise `attachment`.
Filename: `<number>.pdf`.

## 8. Testing and verification

1. **Vitest unit**: `lib/sales/money.ts` (decimal quantities, discount, each tax rate, rounding), Zod schemas, status helpers.
2. **Vitest + PGlite migration tests** (`tests/db/*.test.ts`): load a stub of Supabase (`auth.users`, `auth.uid()` from a GUC,
   `authenticated`/`anon` roles, `storage.buckets/objects`), apply 0001–0008 inside a transaction ending in `ROLLBACK`, then assert:
   numbering sequence + concurrency (two calls → distinct numbers), quote without lines cannot be sent, expired quote cannot be accepted,
   double `confirm_quote` returns the same order, double invoice rejected when fully invoiced, partial payment → `PARTIALLY_PAID`,
   overpayment rejected, second payment → `PAID`, cancelled invoice rejects payments, product price change leaves lines intact,
   RLS: employee without `sales_enabled` sees nothing, seller sees only own quotes, cost hidden without `can_view_costs`.
3. `npx tsc --noEmit` and `npm run build`.
4. Browser (single tab, Supabase from `.env.local`, data prefixed `TEST-`): the 20-step §35 flow as ADMIN, plus the §36 checks that need UI
   (double click, refresh, mobile width 375 px). EMPLOYEE checks only if the user provides a test employee account.
5. The user applies `0008_sales_module.sql` in the Supabase SQL Editor after step 2 passes.

## 9. Documentation

`SALES_MODULE_CONTEXT.md` at repo root: architecture, tables, relations, routes, statuses, flows, permissions,
migrations, decisions, pending work, known issues, and the §41 AI-agent analysis (objective, data, trigger, action,
autonomy, confirmation, audit, risk). No AI agent is implemented in this MVP.

## 10. Risks

- Testing runs against the `.env.local` Supabase, which may be production: all test records use the `TEST-` prefix and the
  migration is additive only. Sequences consumed by tests are not rolled back (numbers are never reused by design).
- PGlite is not Supabase: it validates SQL, triggers and RLS logic, but not PostgREST behaviour; the browser pass covers that.
- `@react-pdf/renderer` on Next 14 needs `serverComponentsExternalPackages`; verified in `npm run build`.
