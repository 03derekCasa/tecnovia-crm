# Sales Module Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a native Sales module to Tecnovia CRM covering Opportunity → Quote → Sales order → Invoice → Payment, with products, settings, PDFs, pending work, dashboard and reports.

**Architecture:** Business rules live in Postgres (migration `0008_sales_module.sql`: tables, calculation triggers, RLS, `security definer` RPCs). Next.js server actions validate with Zod and call RPCs through the session Supabase client; pages follow the existing list/record/form/dashboard patterns and components.

**Tech Stack:** Next.js 14.2.15 App Router, TypeScript strict, Tailwind, Supabase (`@supabase/ssr`), Zod, sonner, lucide-react, `@react-pdf/renderer` 4.x, `decimal.js` 10.x; tests with `vitest` + `@electric-sql/pglite`.

**Spec:** `docs/superpowers/specs/2026-10-28-sales-module-design.md` (sections referenced as "Spec §n").

## Global Constraints

- Code, comments, commit messages and docs in English; all UI copy in Spanish (Spain), matching existing screens.
- Use only existing colours/tokens/components: `crm-card`, `crm-field`, `crm-label`, `crm-label-required`, `crm-error`, `crm-help`, `crm-form-section`, `crm-kicker`, `crm-tabs`, `crm-status-*`, `Button`, `SubmitButton`, `StatusBadge`, `EmptyState`, `ConfirmDialog`, `Breadcrumbs`, `SectionTabs`, `Card`/`StatCard`, palette `#111116 #55545F #8A8996 #E3E2EC #D2D1DD #F4F4F8`, `brand-*`, `clay-*`, `attention-*`. No new colours, fonts or UI kits.
- Never edit migrations 0001–0007. All schema work goes into `supabase/migrations/0008_sales_module.sql` (sections appended by Tasks 2–4).
- Every new SQL function: `set search_path = public` and `set statement_timeout = '5s'`; `security definer` functions check permissions with the helpers from Task 2 and `raise exception` with Spanish user-facing messages (`using errcode = 'P0001'`).
- Money: `numeric(12,2)`, quantities `numeric(12,3)`, rates `numeric(5,2)`; explicit `round(x, 2)`; never JS floats for money (use `lib/sales/money.ts`).
- Sales code never uses `createAdminClient()`; it uses `createServerSupabaseClient()` (RLS) and `.rpc(...)`.
- Status always rendered with `StatusBadge` (icon + text + colour).
- Mutations: `SubmitButton`/`useTransition` disabled while pending → `ActionResult` → `toast` → `router.refresh()`/`router.push()`.
- Numbers format `Q-2026-0001`, `SO-2026-0001`, `INV-2026-0001` (prefix from `company_settings`).
- Commits: Conventional Commits (`feat(sales): …`, `test(sales): …`), ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Each task ends with `npm test` and `npx tsc --noEmit` green. UI tasks also run `npm run build` at the end of the task.
- Implementers never open browsers; browser verification is done by the main session.
- Detail/list types returned by a service (`QuoteDetail`, `QuoteListRow`, `OrderDetail`, `InvoiceDetail`, `CustomerSales`, `SalesReport`, `PendingItem`) are exported from the service file that returns them; row types live in `lib/sales/types.ts`.

## Review Focus

1. Spanish decimal input (`1,5`, `1.250,50`) in quantity/price/payment fields must parse correctly, not become `NaN` or `1.25` → `parseDecimal` tests in Task 5.
2. "Crear cliente" from the autocomplete with an email that already exists must link the existing contact with a clear message, not fail on the unique `normalized_email` → test in Task 8.
3. Refresh or Back after "Confirmar venta" / "Crear factura" must not create a second document → idempotency tests in Task 4 and redirect-to-existing in Tasks 10/12.
4. A product deactivated or repriced after being quoted must not change or break the quote, its order or invoice → test in Task 3.
5. Payment of an amount with more than 2 decimals or exactly equal to the pending amount after a previous partial payment → `PAID`, with no rounding residue → test in Task 4.

---

## File Structure

```
supabase/migrations/0008_sales_module.sql      Tasks 2-4 (sections: permissions+catalog, documents, functions)
tests/db/harness.ts                            PGlite + Supabase stub + migration loader + role helpers
tests/db/supabase-stub.sql                     auth/storage schemas, roles, auth.uid()
tests/db/*.test.ts                             DB behaviour tests
tests/unit/*.test.ts                           money/status/validation tests
vitest.config.ts
lib/sales/{types,money,status,permissions,errors}.ts
lib/validations/sales.ts
lib/services/sales/{settings,products,quotes,orders,invoices,payments,customers,pending,reports,search}.ts
app/api/sales/search/route.ts
app/(crm)/sales/...                            pages + actions.ts per area
components/forms/remote-search-select.tsx
components/sales/{line-editor,document-chain,document-totals,money-input,charts}.tsx
components/sales/pdf/{pdf-parts,quote-pdf,invoice-pdf}.tsx
SALES_MODULE_CONTEXT.md
```

---

### Task 1: Test tooling and PGlite harness

**Files:**
- Modify: `package.json` (scripts `test`, `test:watch`; deps `@react-pdf/renderer@^4.9.0`, `decimal.js@^10.6.0`; devDeps `vitest`, `@electric-sql/pglite@^0.5.12`)
- Modify: `next.config.js` (add `experimental: { serverComponentsExternalPackages: ["@react-pdf/renderer"] }`)
- Create: `vitest.config.ts` (node environment, alias `@` → repo root, include `tests/**/*.test.ts`, `testTimeout: 30000`)
- Create: `tests/db/supabase-stub.sql`, `tests/db/harness.ts`
- Test: `tests/db/existing-migrations.test.ts`

**Interfaces:**
- Produces:
  - `createTestDb(opts?: { through?: string }): Promise<TestDb>` — new PGlite instance with `pgcrypto` (`@electric-sql/pglite/contrib/pgcrypto`), stub applied, then every `supabase/migrations/*.sql` in name order up to and including `through` (default: all).
  - `type TestDb = { db: PGlite; createUser(opts: { email: string; role?: "ADMIN" | "EMPLOYEE"; flags?: Partial<Record<"sales_enabled"|"can_view_costs"|"can_manage_invoices"|"can_manage_products", boolean>> }): Promise<string>; as<T>(userId: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T>; close(): Promise<void> }`
  - `as()` runs `fn` inside `BEGIN; SET LOCAL ROLE authenticated; set_config('request.jwt.claim.sub', userId, true)` … `ROLLBACK` is NOT used here (callers need committed fixtures); the whole DB is in-memory and discarded on `close()`.
  - `withRollback(db, fn)` — runs `fn` inside `BEGIN … ROLLBACK` (used by the migration smoke test).
- Stub must provide: schemas `auth`, `storage`; `auth.users(id uuid pk default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', created_at timestamptz default now())`; `auth.uid()` returning `nullif(current_setting('request.jwt.claim.sub', true), '')::uuid`; `auth.role()`; roles `anon`, `authenticated`, `service_role` (`nologin`), granted usage on `public`, `auth`, `storage`; `storage.buckets(id text pk, name text, public boolean, …)`, `storage.objects(id uuid, bucket_id text, name text, owner uuid, created_at timestamptz)`, `storage.foldername(text) returns text[]`. Add whatever else 0001–0007 reference until they apply cleanly; strip nothing from the migrations. After migrations: `grant select, insert, update, delete on all tables in schema public to authenticated` (mirrors Supabase defaults).

- [ ] **Step 1: Install dependencies** — `npm install @react-pdf/renderer@^4.9.0 decimal.js@^10.6.0` and `npm install -D vitest @electric-sql/pglite@^0.5.12`.
- [ ] **Step 2: Write the failing test** `tests/db/existing-migrations.test.ts`:
  - `it("applies 0001-0007 on the Supabase stub")` → `createTestDb({ through: "0007" })` resolves; `select count(*) from public.opportunities` returns 0.
  - `it("creates an EMPLOYEE profile when an auth user is inserted")` → `createUser({ email: "a@test.dev" })` then `profiles.role = 'EMPLOYEE'`.
  - `it("is_admin() is true only for ADMIN")` → via `as(adminId, …)` / `as(employeeId, …)`.
- [ ] **Step 3: Run** `npm test` → FAIL (harness missing).
- [ ] **Step 4: Implement** the stub, harness and `vitest.config.ts`.
- [ ] **Step 5: Run** `npm test` → PASS; `npx tsc --noEmit` → no errors; `npm run build` → succeeds.
- [ ] **Step 6: Commit** `test(sales): add vitest and PGlite migration harness`.

---

### Task 2: Migration — permissions, settings, numbering, catalog

**Files:**
- Create: `supabase/migrations/0008_sales_module.sql` (section header `-- 1) Permissions, settings, numbering, catalog`)
- Test: `tests/db/sales-catalog.test.ts`

**Interfaces:**
- Produces (SQL, exactly as Spec §3.2–3.3): `profiles` flags; `can_sell()`, `can_view_costs()`, `can_manage_invoices()`, `can_manage_products()`; enums from Spec §3.1 (all four, created here); `company_settings` (seeded row); bucket `branding` (private); `document_sequences`; `next_document_number(p_series text) returns text` (execute revoked from `public`, `anon`, `authenticated`); `product_categories`; `products`; view `products_catalog`; RLS + policies for these tables; new `can_sell()` SELECT + INSERT policies on `contacts` and `companies`.

- [ ] **Step 1: Write failing tests** in `tests/db/sales-catalog.test.ts`:
  - `next_document_number('quote')` called twice (as postgres) → `Q-<current year>-0001`, `Q-<current year>-0002`; `'order'` → `SO-…-0001`; `'invoice'` → `INV-…-0001`; after `update company_settings set quote_prefix = 'PRE'` → `PRE-…-0003`.
  - `authenticated` calling `next_document_number` → error (permission denied).
  - Employee without `sales_enabled`: `select from products_catalog` → 0 rows; `select from contacts` → 0 rows.
  - Seller (`sales_enabled`) sees `products_catalog` rows, gets 0 rows from `products` (cost hidden), can insert a contact, cannot update one.
  - Seller with `can_view_costs` reads `products.cost_price`.
  - Seller with `can_manage_products` inserts/updates a product; seller without it → RLS error; nobody can `delete from products` (0 rows affected).
  - Duplicate SKU differing only in case → unique violation; two products with null SKU → OK.
  - Seller cannot `update company_settings`; admin can.
- [ ] **Step 2: Run** `npm test -- sales-catalog` → FAIL.
- [ ] **Step 3: Implement** section 1 of `0008_sales_module.sql`, idempotent (`if not exists`, `create or replace`, `drop policy if exists`, `on conflict do nothing`).
- [ ] **Step 4: Run** `npm test` → PASS (Task 1 tests still green).
- [ ] **Step 5: Commit** `feat(sales): add permissions, settings, numbering and catalog schema`.

---

### Task 3: Migration — documents, lines, calculations

**Files:**
- Modify: `supabase/migrations/0008_sales_module.sql` (append `-- 2) Quotes, orders, invoices, payments`)
- Test: `tests/db/sales-documents.test.ts`

**Interfaces:**
- Consumes: Task 2 helpers and enums.
- Produces: tables `sales_quotes`, `sales_quote_lines`, `sales_orders`, `sales_order_lines`, `invoices`, `invoice_lines`, `payments` exactly as Spec §3.3; line trigger function `sales_compute_line()`; header trigger function `sales_recompute_document_totals()` (one function, dispatching on `TG_TABLE_NAME`); `payments_recompute_invoice()` trigger (Spec §3.5 last paragraph); `updated_at` triggers via existing `set_updated_at()`; indexes; RLS select policies per Spec §3.6 (no direct insert/update/delete policies for `authenticated` on these tables).

- [ ] **Step 1: Write failing tests** (insert fixtures as the `postgres` superuser, bypassing RLS):
  - Line `quantity 1.5, unit_price 10.00, discount 10, tax 21` → `line_discount 1.50, line_subtotal 13.50, line_tax 2.84, line_total 16.34`.
  - Lines with tax 21, 10, 4, 0 on one quote → header `subtotal`, `discount_total`, `tax_total`, `total = subtotal + tax_total`; deleting a line updates the header.
  - `quantity 0` → check violation; `discount_percent 101` → check violation.
  - Updating `products.sale_price` and setting `active = false` leaves existing quote lines and totals unchanged (Review Focus 4).
  - `invoices.amount_due` = `total - amount_paid`.
  - Inserting a payment of 400 on a 1000 invoice → `amount_paid 400`, `status PARTIALLY_PAID`; voiding it (`voided_at = now()`) → `amount_paid 0`, `status ISSUED`.
  - RLS: seller A sees own quote, not seller B's; employee without `sales_enabled` sees none; seller without `can_manage_invoices` sees 0 invoices/payments; `authenticated` insert into `sales_quotes` → RLS error.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(sales): add sales documents schema and calculation triggers`.

---

### Task 4: Migration — RPC functions

**Files:**
- Modify: `supabase/migrations/0008_sales_module.sql` (append `-- 3) Functions` and final `notify pgrst, 'reload schema';`)
- Test: `tests/db/sales-flow.test.ts`

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces (signatures fixed; behaviour per Spec §3.5):
  - `save_quote(p_quote jsonb, p_lines jsonb) returns uuid` — `p_quote` keys: `id?, contact_id?, company_id?, opportunity_id?, salesperson_id?, quote_date?, valid_until?, notes?, terms?, customer_name?`; `p_lines` items: `product_id?, description, quantity, unit_price, discount_percent, tax_rate` (array order = `position`).
  - `set_quote_status(p_quote_id uuid, p_status quote_status) returns void`
  - `confirm_quote(p_quote_id uuid) returns uuid` (order id)
  - `set_order_status(p_order_id uuid, p_status sales_order_status) returns void`
  - `create_invoice_from_order(p_order_id uuid, p_lines jsonb, p_issue_date date default current_date, p_due_date date default null, p_notes text default null) returns uuid` — `p_lines` items `{order_line_id, quantity}`; null `p_lines` = all remaining; null due date = issue + `invoice_due_days`.
  - `cancel_invoice(p_invoice_id uuid, p_reason text) returns void`
  - `register_payment(p_invoice_id uuid, p_amount numeric, p_payment_date date default current_date, p_method payment_method default 'TRANSFER', p_reference text default null, p_notes text default null) returns uuid`
  - `void_payment(p_payment_id uuid, p_reason text) returns void`
  - `cancel_quote`/`cancel_order` are covered by the status functions (store `cancelled_at/by`, optional reason via `p_reason text default null` added as last param to both status functions).
  - `sales_report(p_months int default 12) returns jsonb` with keys: `kpis {invoiced_this_month, open_quotes_count, open_quotes_value, orders_to_invoice_count, orders_to_invoice_value, receivable_count, receivable_value, overdue_count, overdue_value, average_ticket, conversion_rate, pipeline_value}`, `monthly [{month 'YYYY-MM', invoiced}]`, `by_salesperson [{id, name, invoiced}]`, `by_customer [{contact_id, company_id, name, invoiced}]`, `top_products [{product_id, description, quantity, revenue}]`, `collected_vs_pending {collected, pending}`.
  - All execute granted to `authenticated` (except `next_document_number`).

- [ ] **Step 1: Write failing tests** — one `describe` walking the §35 flow as an ADMIN, plus edge cases:
  - `save_quote` with a contact → number `Q-YYYY-0001`, `valid_until = today + 30`, customer snapshot copied, totals computed; editing it again keeps the number.
  - `set_quote_status(SENT)` with zero lines → error `"El presupuesto no tiene líneas"`; with lines → `SENT`, `sent_at` set, linked opportunity `NEW` → `PROPOSITION`.
  - `save_quote` on a SENT quote → error `"Solo se pueden editar presupuestos en borrador"`.
  - Expired (`valid_until` yesterday, SENT) → `set_quote_status(ACCEPTED)` error `"El presupuesto ha caducado"`.
  - `confirm_quote` on DRAFT → error; on ACCEPTED twice → same order id both times; order lines equal quote lines; opportunity `WON`, `value = quote.total` (Review Focus 3).
  - `set_order_status(DELIVERED)` → `delivered_at` set, tracked product stock decremented once (calling DELIVERED again does not decrement twice); cancel after delivery restores stock.
  - Seller without `can_manage_invoices` → `create_invoice_from_order` error `"No tienes permiso para gestionar facturas"`.
  - Partial invoice of 1 of 2 units → order `PARTIALLY_INVOICED`; second invoice with null lines → remaining unit, order `INVOICED`; third → error `"El pedido ya está totalmente facturado"`; quantity above remaining → error.
  - Order cancel with an active invoice → error.
  - `register_payment(400)` on 1000 → `PARTIALLY_PAID`, due 600; `register_payment(600.001)` → error `"El pago supera el importe pendiente"`; `register_payment(600)` → `PAID`, `amount_due 0` (Review Focus 5); payment on `PAID` or `CANCELLED` invoice → error.
  - `cancel_invoice` with payments → error; without → `CANCELLED`, order line `quantity_invoiced` released and order status recomputed; as non-admin → error.
  - `sales_report()` returns the KPI keys with numeric values matching the fixtures; seller without invoice permission gets `invoiced_this_month = 0` and only own quotes in `open_quotes_count`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (lock with `select … for update` in `confirm_quote`, `create_invoice_from_order`, `register_payment`, `set_order_status`). **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Smoke test in rollback** — add `it("0008 applies inside a rolled-back transaction on a 0007 database")` using `withRollback` and assert `sales_quotes` no longer exists afterwards. Run → PASS.
- [ ] **Step 6: Commit** `feat(sales): add sales workflow functions`.

> **Gate (main session):** after Task 4 the main session asks the user to run `0008_sales_module.sql` in the Supabase SQL Editor before UI verification.

---

### Task 5: Sales core library

**Files:**
- Create: `lib/sales/types.ts`, `lib/sales/money.ts`, `lib/sales/status.ts`, `lib/sales/permissions.ts`, `lib/sales/errors.ts`, `lib/validations/sales.ts`
- Modify: `lib/auth.ts` (`CurrentProfile` + four boolean flags; fallback `false`)
- Test: `tests/unit/money.test.ts`, `tests/unit/status.test.ts`, `tests/unit/validations.test.ts`, `tests/db/money-parity.test.ts`

**Interfaces:**
- Produces:
  - `types.ts`: `QuoteStatus`, `SalesOrderStatus`, `InvoiceStatus`, `PaymentMethod` unions (Spec §3.1); row types `Product`, `ProductCategory`, `CompanySettings`, `Quote`, `QuoteLine`, `SalesOrder`, `SalesOrderLine`, `Invoice`, `InvoiceLine`, `Payment`; `ActionResult<T = undefined> = { ok: true; message: string; data?: T } | { ok: false; message: string; fieldErrors?: Record<string, string> }`.
  - `money.ts`: `type LineInput = { quantity: string | number; unitPrice: string | number; discountPercent: string | number; taxRate: string | number }`; `computeLine(l: LineInput): { discount: string; subtotal: string; tax: string; total: string }` (2-decimal strings, same formula as Spec §3.4, `Decimal.ROUND_HALF_UP`); `computeTotals(lines: LineInput[]): { subtotal; discountTotal; taxTotal; total: string; taxBreakdown: { rate: string; base: string; tax: string }[] }`; `parseDecimal(input: string): string | null`; `formatMoney(value: string | number | null | undefined, currency = "EUR"): string` (`es-ES`); `formatQuantity(value): string`.
  - `status.ts`: `effectiveQuoteStatus(q: { status: QuoteStatus; valid_until: string }, today?: string): QuoteStatus`; `effectiveInvoiceStatus(i: { status: InvoiceStatus; due_date: string }, today?: string): InvoiceStatus`; `QUOTE_STATUS_LABELS`, `ORDER_STATUS_LABELS`, `INVOICE_STATUS_LABELS`, `PAYMENT_METHOD_LABELS`; `nextOrderStatuses(s: SalesOrderStatus): SalesOrderStatus[]`.
  - `permissions.ts` (`server-only`): `type SalesPermissions = { isAdmin; canSell; canViewCosts; canManageInvoices; canManageProducts: boolean }`; `getSalesPermissions(profile: CurrentProfile): SalesPermissions`; `requireSalesPermission(flag: keyof SalesPermissions = "canSell"): Promise<{ user; profile: CurrentProfile; permissions: SalesPermissions }>` (redirects to `/dashboard`).
  - `errors.ts`: `dbErrorMessage(error: { code?: string; message: string }): string` — `P0001` → message as is; `23505` → "Ya existe un registro con ese valor (referencia, SKU o código de barras)."; `42501` → "No tienes permiso para realizar esta acción."; otherwise `"Error de base de datos: " + message`.
  - `validations/sales.ts`: `productSchema`, `categorySchema`, `quoteLineSchema`, `quoteSchema` (customer: at least one of `contactId`/`companyId`), `invoiceFromOrderSchema`, `paymentSchema` (amount > 0, max 2 decimals after `parseDecimal`), `companySettingsSchema` (validity/due days 0–365, tax 0–100, prefixes `^[A-Z0-9]{1,6}$`); exported inferred types `ProductInput`, `QuoteInput`, etc. Decimal fields accept Spanish format via `z.string().transform(parseDecimal)`.

- [ ] **Step 1: Write failing tests:**
  - `parseDecimal("1,5") === "1.5"`, `parseDecimal("1.250,50") === "1250.5"`, `parseDecimal("1250.50") === "1250.5"`, `parseDecimal("abc") === null`, `parseDecimal("") === null` (Review Focus 1).
  - `computeLine({ quantity: "1.5", unitPrice: "10", discountPercent: "10", taxRate: "21" })` → `{ discount: "1.50", subtotal: "13.50", tax: "2.84", total: "16.34" }`; `0.1 * 3` style case `quantity 3, unitPrice "0.10"` → subtotal `"0.30"`.
  - `computeTotals` with rates 21/10/4/0 → breakdown has 4 entries, totals add up.
  - `formatMoney(1450)` → `"1450,00 €"` or `"1.450,00 €"` (assert with `Intl` output for es-ES).
  - `effectiveQuoteStatus({ status: "SENT", valid_until: "2026-01-01" }, "2026-02-01") === "EXPIRED"`; DRAFT stays DRAFT; `effectiveInvoiceStatus` ISSUED past due → `OVERDUE`; PAID never overdue.
  - `paymentSchema` rejects `"0"`, `"-5"`, `"10,555"`; accepts `"10,55"`.
  - `money-parity.test.ts`: 20 deterministic line combinations — `computeLine` equals the SQL trigger output from Task 3.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test` and `npx tsc --noEmit` → PASS.
- [ ] **Step 5: Commit** `feat(sales): add money, status, permission and validation helpers`.

---

### Task 6: Navigation, permissions plumbing, status badges, team permissions

**Files:**
- Modify: `components/layout/sidebar.tsx`, `components/layout/crm-shell.tsx`, `components/layout/header-wrapper.tsx` (only if it forwards role), `app/(crm)/layout.tsx`, `middleware.ts`, `components/ui/badge.tsx`
- Modify: `app/(crm)/team/[id]/page.tsx`, `app/(crm)/team/[id]/actions.ts`, `lib/services/people.ts` (accept the four flags)
- Create: `app/(crm)/sales/layout.tsx` (calls `requireSalesPermission()`), `app/(crm)/sales/page.tsx` (temporary heading only; replaced in Task 15)

**Interfaces:**
- Consumes: `getSalesPermissions`, `SalesPermissions` (Task 5).
- Produces: `CrmShell`/`Sidebar` prop `salesPermissions: SalesPermissions`. Sidebar group `{ label: "Ventas", items: [...] }` placed after "CRM" for ADMIN and after "Mi espacio" for sellers. Items and icons: Resumen `/sales` `BarChart3`; Presupuestos `/sales/quotes` `FileText`; Pedidos `/sales/orders` `ShoppingCart`; Facturas `/sales/invoices` `Receipt` (needs `canManageInvoices`); Pagos `/sales/payments` `Banknote` (needs `canManageInvoices`); Productos `/sales/products` `Package`; Clientes `/sales/customers` `Contact`; Pendientes `/sales/pending` `ListTodo`. Active state for `/sales` must match only exactly `/sales` (not every child).
- Badge additions (label · style · icon): `SENT` Enviado · amber · `Send`; `EXPIRED` Caducado · clay · `CalendarX`; `CONFIRMED` Confirmado · lime · `Check`; `PROCESSING` En preparación · amber · `Clock3`; `READY` Listo · lime · `PackageCheck`; `DELIVERED` Entregado · lime · `Truck`; `PARTIALLY_INVOICED` Facturado parcial · amber · `CircleDot`; `INVOICED` Facturado · lime · `Check`; `ISSUED` Emitida · neutral · `FileText`; `PARTIALLY_PAID` Pago parcial · amber · `Clock3`; `PAID` Pagada · lime · `Check`. Existing keys unchanged; callers needing gender-specific labels pass `label`.
- Middleware: add `/sales`, `/attendance`, `/onboarding`, `/evaluations`, `/admissions` to prefixes and matcher.
- Team record: new form section "Permisos de ventas" with four checkboxes (labels: "Puede vender", "Ver costes", "Gestionar facturas y cobros", "Gestionar productos"), help text noting ADMIN already has all; dependent flags disabled in UI when "Puede vender" is off; action `updateSalesPermissionsAction(id, formData)` (admin only) stores them.

- [ ] **Step 1: Implement** the changes above.
- [ ] **Step 2: Run** `npx tsc --noEmit`, `npm test`, `npm run build` → all pass.
- [ ] **Step 3: Commit** `feat(sales): add sales navigation and seller permissions`.

---

### Task 7: Settings — company data and sales defaults

**Files:**
- Create: `lib/services/sales/settings.ts`, `app/(crm)/settings/actions.ts`, `components/sales/settings-form.tsx` (client)
- Modify: `app/(crm)/settings/page.tsx` (rewrite readable; keep existing account card; show real role)

**Interfaces:**
- Produces: `getCompanySettings(): Promise<CompanySettings>`; `updateCompanySettings(input: CompanySettingsInput): Promise<CompanySettings>` (admin); `uploadCompanyLogo(file: File): Promise<string>` (bucket `branding`, path `logo/<timestamp>.<ext>`, png/jpg/webp ≤ 1 MB); `getCompanyLogoBytes(): Promise<{ data: Uint8Array; mime: string } | null>` (for PDFs); `getCompanyLogoUrl(): Promise<string | null>` (signed, 1 h); actions `saveCompanySettingsAction(prev, formData): Promise<ActionResult>` and `uploadLogoAction(formData): Promise<ActionResult>`.
- UI: two `crm-form-section`s — "Datos de empresa" (Nombre comercial*, Razón social, NIF, Dirección, Ciudad, CP, País, Email, Teléfono, Logo) and "Ventas" (Validez del presupuesto (días)*, Vencimiento de facturas (días)*, IVA por defecto (%)*, Moneda* (select with only `EUR` for now, help "Preparado para otras monedas"), Serie presupuestos*, Serie pedidos*, Serie facturas*). Non-admins see read-only values. Field errors via `fieldErrors`.

- [ ] **Step 1: Write failing test** `tests/unit/validations.test.ts` additions: `companySettingsSchema` rejects prefix `"q-"`, accepts `"Q"`; rejects validity `-1`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run build` → PASS.
- [ ] **Step 5: Commit** `feat(sales): add company and sales settings`.

---

### Task 8: Remote search API and autocomplete

**Files:**
- Create: `lib/services/sales/search.ts`, `app/api/sales/search/route.ts`, `components/forms/remote-search-select.tsx`, `app/(crm)/sales/customers/actions.ts` (quick-create only)
- Test: `tests/db/customer-quick-create.test.ts`

**Interfaces:**
- Produces:
  - `type SearchType = "customer" | "company" | "product" | "salesperson"`; `type SearchResult = { value: string; label: string; meta?: string; kind?: "contact" | "company"; extra?: Record<string, string | null> }`.
  - `searchEntities(type: SearchType, q: string): Promise<SearchResult[]>` — max 10, `ilike` on: contacts (first/last name, email) + companies (name, tax_id) for `customer` (value prefixed `contact:<id>` / `company:<id>`); products via `products_catalog` (name, sku, barcode exact), active only, `extra = { sale_price, tax_rate, description, sku }`; salesperson via `profiles` where admin or `sales_enabled`. Escapes `%`, `_`, `,` and `()` in `q` before building `.or()` filters.
  - `GET /api/sales/search?type=&q=` → `401` unauthenticated, `403` without `canSell`, `400` bad type, else `{ results }`.
  - `<RemoteSearchSelect name label type required? defaultValue?: SearchResult | null onSelect?(r: SearchResult | null) createLabel?: string onCreate?(query: string): Promise<SearchResult | null> placeholder? error? />` — 250 ms debounce, `AbortController`, keyboard (↑ ↓ Enter Esc), `role="combobox"`/`listbox`, loading and empty states, hidden input with value.
  - `quickCreateCustomerAction(input: { name: string; email?: string; taxId?: string; kind: "contact" | "company" }): Promise<ActionResult<SearchResult>>` — contact: if `normalized_email` exists, return the existing contact with `message: "Ya existía un cliente con ese email; se ha seleccionado."`; company: reuse by `normalized_name`.
- [ ] **Step 1: Write failing test** (PGlite, seller role): inserting a contact whose normalized email exists is detected by the same lookup the action uses (`select id from contacts where normalized_email = $1`) and the insert is skipped (Review Focus 2) — test the extracted pure helper `findOrCreateContact(tx, input)` placed in `lib/services/sales/customers-core.ts` taking a query function, so it runs against PGlite.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`, `npx tsc --noEmit` → PASS.
- [ ] **Step 5: Commit** `feat(sales): add remote search and customer quick create`.

---

### Task 9: Products and categories

**Files:**
- Create: `lib/services/sales/products.ts`, `app/(crm)/sales/products/page.tsx`, `app/(crm)/sales/products/new/page.tsx`, `app/(crm)/sales/products/[id]/page.tsx`, `app/(crm)/sales/products/actions.ts`, `components/sales/product-form.tsx`, `components/sales/money-input.tsx`

**Interfaces:**
- Produces: `listProducts(f: { q?: string; categoryId?: string; status?: "active" | "inactive" | "all" }): Promise<Product[]>` (reads `products` when `canViewCosts || canManageProducts`, else `products_catalog`); `getProduct(id)`; `createProduct(input: ProductInput)`; `updateProduct(id, input)`; `setProductActive(id, active: boolean)`; `listCategories()`; `createCategory(input)`. Actions return `ActionResult<{ id: string }>`. `<MoneyInput name label required? defaultValue? suffix?="€" error? />` (text input, `inputMode="decimal"`, used everywhere for money/quantities/percentages).
- List: toolbar with search (name/SKU/barcode, GET form), category filter, status filter; table columns Nombre, SKU, Categoría, Precio, IVA, Stock (with `attention` "Stock bajo" badge when `stock_quantity <= minimum_stock`), Coste (only with permission), Estado; empty state with "Nuevo producto" (only with `canManageProducts`).
- Form sections: "Producto" (Nombre*, Descripción, Categoría (select + inline "Nueva categoría" mini-form), SKU, Código de barras), "Precio" (Precio de venta*, IVA %* default from settings, Coste), "Stock" (Controlar stock, Stock actual, Stock mínimo). Deactivate/reactivate via `ConfirmDialog` in a separated danger zone.

- [ ] **Step 1: Implement.** **Step 2: Run** `npm test`, `npx tsc --noEmit`, `npm run build` → PASS.
- [ ] **Step 3: Commit** `feat(sales): add product catalog screens`.

---

### Task 10: Quotes — services, line editor, list, form, record

**Files:**
- Create: `lib/services/sales/quotes.ts`, `app/(crm)/sales/quotes/{page,new/page,[id]/page}.tsx`, `app/(crm)/sales/quotes/actions.ts`, `components/sales/line-editor.tsx`, `components/sales/quote-form.tsx`, `components/sales/document-totals.tsx`, `components/sales/document-chain.tsx`, `components/sales/quote-actions.tsx`

**Interfaces:**
- Consumes: Task 5 money/status/validation, Task 8 `RemoteSearchSelect`, Task 7 `getCompanySettings`.
- Produces:
  - `listQuotes(f: { q?: string; status?: QuoteStatus | "OPEN"; salespersonId?: string }): Promise<QuoteListRow[]>`; `getQuote(id): Promise<QuoteDetail | null>` (lines, salesperson, opportunity + request id/subject, order id/number); `listQuotesForOpportunity(opportunityId): Promise<{ id; number; status; valid_until; total }[]>`; `saveQuote(input: QuoteInput): Promise<{ id: string; number: string }>`; `setQuoteStatus(id, status, reason?)`; `confirmQuote(id): Promise<{ orderId: string; orderNumber: string }>`.
  - Actions: `saveQuoteAction(input: QuoteInput): Promise<ActionResult<{ id; number }>>`, `setQuoteStatusAction(id, status, reason?)`, `confirmQuoteAction(id): Promise<ActionResult<{ orderId }>>`.
  - `<LineEditor lines onChange currency readOnly? />` — rows: product (`RemoteSearchSelect type="product"`; selecting fills description, unit price, tax rate, all still editable), description*, quantity* (default 1), unit price*, discount %, tax %, line total (computed with `computeLine`); add/remove/reorder (up/down buttons); `computeTotals` footer via `<DocumentTotals totals currency />` with tax breakdown.
  - `<DocumentChain items: { label: string; number?: string; href?: string; status?: string }[] />` — horizontal on desktop, stacked on mobile; missing levels shown muted ("Sin pedido").
- Form (`/sales/quotes/new`, and editing DRAFT on record page): sections "Cliente" (Cliente* customer search with "Crear cliente", Empresa (company search, auto-filled from contact's company), Oportunidad (read-only link if `opportunityId`)), "Condiciones" (Fecha* today, Válido hasta* today + settings, Vendedor (salesperson search, default current user), Notas, Condiciones), "Líneas", totals. Primary "Guardar presupuesto" (pending text "Guardando…"); on success toast `✓ Presupuesto <number> guardado` and `router.push(/sales/quotes/<id>)`. Server field errors shown next to fields.
- Record: header (number, `StatusBadge` of `effectiveQuoteStatus`, customer, total), `DocumentChain`, lines read-only, totals, action bar by status: DRAFT → Editar (inline form), Marcar como enviado; SENT → Aceptar, Rechazar, Volver a borrador; ACCEPTED → **Confirmar venta** (primary; disabled while pending; on success push to the order); any non-final → Cancelar (ConfirmDialog, danger zone). If an order exists, show "Ver pedido SO-…" instead of Confirmar venta. Always: Vista previa PDF / Descargar PDF links (routes from Task 17; render the links now).
- List: search, status filter (Todos, Abiertos, each status), columns Número, Cliente, Fecha, Válido hasta, Vendedor, Total, Estado; empty state with "Nuevo presupuesto".

- [ ] **Step 1: Write failing unit test** `tests/unit/line-editor-state.test.ts` for the pure reducer `lineEditorReducer` (export from `components/sales/line-editor-state.ts`): `ADD` adds quantity "1"; `SELECT_PRODUCT` fills description/price/tax; `UPDATE` keeps manual price after product selection; `REMOVE`; `MOVE`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run build` → PASS.
- [ ] **Step 5: Commit** `feat(sales): add quotes with line editor`.

---

### Task 11: Opportunity → Quote integration

**Files:**
- Modify: `app/(crm)/requests/[id]/page.tsx` (opportunity panel only)

**Interfaces:**
- Consumes: `listQuotesForOpportunity` (Task 10).
- Produces: in the opportunity panel, a "Presupuestos" block: each quote as `Presupuesto: Q-… · <StatusBadge> · Total: 1.450,00 €` linking to `/sales/quotes/<id>`; empty text "Esta oportunidad todavía no tiene presupuesto."; primary link button "Crear presupuesto" → `/sales/quotes/new?opportunityId=<id>` (shown when the opportunity exists). Quote form preloads from the opportunity: contact, company, salesperson = `owner_id` or current user, notes = opportunity title. If the request has no linked contact, the form shows the lead's name/email in the customer search query with the "Crear cliente" option pre-filled.

- [ ] **Step 1: Implement.** **Step 2: Run** `npx tsc --noEmit`, `npm run build` → PASS.
- [ ] **Step 3: Commit** `feat(sales): create quotes from opportunities`.

---

### Task 12: Sales orders and invoice creation form

**Files:**
- Create: `lib/services/sales/orders.ts`, `app/(crm)/sales/orders/{page,[id]/page,[id]/invoice/page}.tsx`, `app/(crm)/sales/orders/actions.ts`, `components/sales/order-actions.tsx`, `components/sales/invoice-from-order-form.tsx`

**Interfaces:**
- Produces: `listOrders(f: { q?; status?: SalesOrderStatus | "TO_INVOICE" | "TO_DELIVER"; salespersonId? })`; `getOrder(id): Promise<OrderDetail | null>` (lines with `remaining = quantity - quantity_invoiced`, quote number/id, opportunity/request ids, invoices list); `setOrderStatus(id, status, reason?)`; actions `setOrderStatusAction`, `createInvoiceFromOrderAction(input: InvoiceFromOrderInput): Promise<ActionResult<{ invoiceId; number }>>`. `createInvoiceFromOrder(input)` lives in `lib/services/sales/invoices.ts` (Task 13 file; create the file here with this one function).
- Record: header, `DocumentChain` (… Presupuesto: Q-… → Pedido → Facturas), lines with invoiced/remaining columns, invoicing progress, workflow buttons from `nextOrderStatuses`, "Crear factura" (only with `canManageInvoices` and remaining > 0; otherwise text "Pedido totalmente facturado" with links to invoices), cancel in danger zone.
- `/sales/orders/[id]/invoice`: form preloaded with every line's remaining quantity (editable 0…remaining), Fecha de emisión* today, Vencimiento* today + `invoice_due_days`, Notas; live totals; submit "Emitir factura" → toast `✓ Factura INV-… emitida` → push to invoice. If nothing remains, redirect to the order with a notice.

- [ ] **Step 1: Implement.** **Step 2: Run** `npm test`, `npx tsc --noEmit`, `npm run build` → PASS.
- [ ] **Step 3: Commit** `feat(sales): add sales orders and invoicing from orders`.

---

### Task 13: Invoices and payments

**Files:**
- Modify: `lib/services/sales/invoices.ts`
- Create: `lib/services/sales/payments.ts`, `app/(crm)/sales/invoices/{page,[id]/page}.tsx`, `app/(crm)/sales/invoices/actions.ts`, `app/(crm)/sales/payments/page.tsx`, `components/sales/payment-form.tsx`, `components/sales/invoice-actions.tsx`

**Interfaces:**
- Produces: `listInvoices(f: { q?; status?: InvoiceStatus | "RECEIVABLE"; from?; to? })`; `getInvoice(id): Promise<InvoiceDetail | null>` (lines, payments, order/quote/opportunity/request ids); `cancelInvoice(id, reason)`; `listPayments(f: { from?; to?; method? })`; `registerPayment(input: PaymentInput): Promise<{ id }>`; `voidPayment(id, reason)`; actions `registerPaymentAction`, `voidPaymentAction`, `cancelInvoiceAction` → `ActionResult`.
- Invoice record: header with `StatusBadge` (`effectiveInvoiceStatus`), Total / Pagado / Pendiente, `DocumentChain` (Pedido: SO-… etc.), lines, totals, payments table (voided rows struck through with "Anulado" badge + reason), "Registrar pago" form (Importe* default = pending, Fecha* today, Método* select of 4, Referencia, Notas; toast `✓ Pago de 400,00 € registrado · Pendiente 600,00 €`), PDF links, admin danger zone "Cancelar factura" (disabled with explanation if it has payments).
- Lists: invoices with Número, Cliente, Emisión, Vencimiento, Total, Pendiente, Estado + filters; payments with Fecha, Factura (link), Cliente, Método, Importe.

- [ ] **Step 1: Implement.** **Step 2: Run** `npm test`, `npx tsc --noEmit`, `npm run build` → PASS.
- [ ] **Step 3: Commit** `feat(sales): add invoices and payments`.

---

### Task 14: Customers (reusing contacts and companies)

**Files:**
- Create: `lib/services/sales/customers.ts`, `app/(crm)/sales/customers/page.tsx`, `app/(crm)/sales/customers/[kind]/[id]/page.tsx`
- Modify: `app/(crm)/contacts/[id]/page.tsx`, `app/(crm)/companies/[id]/page.tsx` (add "Ficha comercial" link)

**Interfaces:**
- Produces: `listCustomers(q?: string): Promise<{ kind: "contact" | "company"; id; name; meta; totalSold: string; pending: string }[]>` (customers with at least one sales document first, then the rest, max 50); `getCustomerSales(kind, id): Promise<CustomerSales>` with `stats { totalSold, pendingCollection, openQuotes, lastPurchase: string | null, averageTicket }`, `opportunities`, `quotes`, `orders`, `invoices`, `payments`, `notes` (contact/company `notes` + opportunity notes). Company aggregates include documents of its contacts.
- Record: header + `StatCard` row (Total vendido, Pendiente de cobro, Presupuestos abiertos, Última compra, Ticket medio) + `SectionTabs` (`?tab=` query: resumen, oportunidades, presupuestos, pedidos, facturas, pagos, notas), each tab a compact table with links and an explanatory empty state. Invoices/payments tabs hidden without `canManageInvoices`.

- [ ] **Step 1: Implement.** **Step 2: Run** `npx tsc --noEmit`, `npm run build` → PASS.
- [ ] **Step 3: Commit** `feat(sales): add customer sales record`.

---

### Task 15: Sales dashboard and reports

**Files:**
- Create: `lib/services/sales/reports.ts`, `components/sales/charts.tsx`
- Modify: `app/(crm)/sales/page.tsx` (replace Task 6 placeholder)

**Interfaces:**
- Consumes: `sales_report` RPC (Task 4), `getPendingWork` is NOT used here (attention list comes from `getAttentionItems`).
- Produces: `getSalesReport(): Promise<SalesReport>` (typed mirror of the RPC jsonb); `getAttentionItems(limit = 10): Promise<{ kind; label; detail; amount?: string; href: string; severity: "clay" | "attention" | "neutral" }[]>` (order: overdue invoices, partially paid, quotes expiring ≤ 7 days, expired quotes, orders to invoice, opportunities without quote); `<BarChart data: { label: string; value: number }[] valueFormatter />` (SVG, accessible `<title>`/`aria-label`, values printed), `<RankList items: { label; value; href? }[] valueFormatter />` (CSS bars).
- Page: heading "Ventas"; KPI `StatCard` row (8 cards, Spec §6); "Requiere tu atención" card list with links; reports grid: "¿Cuánto facturo cada mes?" (BarChart 12 months), "¿Quién vende más?" (by salesperson), "¿Quién me compra más?" (by customer), "¿Qué se vende más?" (top products), "¿Cuánto he cobrado?" (collected vs pending), "¿Cuántos presupuestos acepto?" (conversion). Empty state when there is no sales data yet, linking to "Nuevo presupuesto" and "Productos".

- [ ] **Step 1: Implement.** **Step 2: Run** `npx tsc --noEmit`, `npm run build` → PASS.
- [ ] **Step 3: Commit** `feat(sales): add sales dashboard and reports`.

---

### Task 16: Pending work

**Files:**
- Create: `lib/services/sales/pending.ts`, `app/(crm)/sales/pending/page.tsx`, `components/sales/pending-filters.tsx`

**Interfaces:**
- Produces: `type PendingFilters = { salespersonId?: string; customer?: string; from?: string; to?: string; status?: string; minAmount?: string; maxAmount?: string }`; `getPendingWork(f: PendingFilters): Promise<{ quotesPending; ordersPending; toDeliver; toInvoice; invoicesToCollect; invoicesOverdue; opportunitiesWithoutQuote }>` — each group `{ count: number; total: string; items: PendingItem[] }` (items max 20, sorted by urgency/date).
- Page: filter bar (Vendedor search, Cliente text, Desde/Hasta, Estado, Importe mín/máx) as GET form so filters survive refresh; seven sections with counter chips at the top (anchor links), each section a compact list with the record link and a one-line "what to do" hint (e.g. "Enviar al cliente", "Crear factura", "Registrar cobro"); empty sections show "Nada pendiente aquí". Sellers without invoice permission don't see invoice groups.

- [ ] **Step 1: Implement.** **Step 2: Run** `npx tsc --noEmit`, `npm run build` → PASS.
- [ ] **Step 3: Commit** `feat(sales): add pending work page`.

---

### Task 17: Quote and invoice PDFs

**Files:**
- Create: `components/sales/pdf/pdf-parts.tsx`, `components/sales/pdf/quote-pdf.tsx`, `components/sales/pdf/invoice-pdf.tsx`, `app/(crm)/sales/quotes/[id]/pdf/route.ts`, `app/(crm)/sales/invoices/[id]/pdf/route.ts`
- Test: `tests/unit/pdf.test.ts`

**Interfaces:**
- Consumes: `getQuote`, `getInvoice`, `getCompanySettings`, `getCompanyLogoBytes`, `computeTotals` (for tax breakdown).
- Produces: `renderQuotePdf(data: { quote: QuoteDetail; settings: CompanySettings; logo: { data: Uint8Array; mime: string } | null }): Promise<Buffer>` and `renderInvoicePdf(...)` using `renderToBuffer`; routes `GET` → `401/404` as appropriate, `Content-Type: application/pdf`, `Content-Disposition: attachment; filename="<number>.pdf"` (or `inline` with `?inline=1`), `Cache-Control: no-store`; `export const runtime = "nodejs"`.
- Layout (A4, Helvetica, ink `#111116`, muted `#55545F`, rules `#E3E2EC`): header logo + company block (trade name, legal name, NIF, address, email, phone) / document title ("Presupuesto" | "Factura"), number, dates; customer block (snapshot); salesperson; lines table (Descripción, Cant., Precio, Dto., IVA, Importe); tax breakdown by rate; totals (Subtotal, Descuentos, Impuestos, Total); invoice: Pagado / Pendiente and payment status text; notes and terms; footer "Documento comercial generado por Tecnovia CRM · Página x de y". Missing settings fall back to "Tecnovia".

- [ ] **Step 1: Write failing test** `tests/unit/pdf.test.ts`: `renderQuotePdf` with a fixture (2 lines, no logo) returns a buffer starting with `%PDF`; same for `renderInvoicePdf` with a partial payment.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run build` → PASS.
- [ ] **Step 5: Commit** `feat(sales): add quote and invoice PDFs`.

---

### Task 18: Documentation

**Files:**
- Create: `SALES_MODULE_CONTEXT.md`
- Modify: `README.md` (short "Sales module" section linking the context doc and stating migration 0008 must be run)

**Interfaces:**
- Content per Spec §9: architecture, tables + relations (text diagram), routes, statuses and transitions, flows, permission matrix (Spec §3.6 + UI flags), migration instructions (run `0008_sales_module.sql` in the SQL Editor after a backup), decisions (Spec §2 table), pending work (Spec §1 non-goals), known issues, and the §41 AI-agent analysis. Agents to cover, each with OBJECTIVE / DATA / TRIGGER / ACTION / AUTONOMY / CONFIRMATION / AUDIT / RISK: quote follow-up (SENT quotes near expiry), collections (overdue/partially paid invoices → reminder drafts), lead-to-quote (new request → suggested quote lines from catalog), stock replenishment (stock ≤ minimum), data hygiene (duplicate contacts/companies), sales insights (weekly summary). State that all agents only propose actions; anything that sends a message, changes amounts or statuses needs human approval, and an `audit_log` table is a prerequisite.

- [ ] **Step 1: Write the documents.** **Step 2: Commit** `docs(sales): add sales module context`.

---

## Main-session verification (not delegated)

After Task 18: whole-branch review (`superpowers:requesting-code-review`), then user applies migration 0008, then one browser session against `.env.local` Supabase running the §35 20-step flow as ADMIN with `TEST-` prefixed data, §36 UI checks (double click on Confirmar venta / Emitir factura, refresh after confirm, 375 px width navigation, deactivated product in autocomplete, overpayment message), then `superpowers:verification-before-completion` and `superpowers:finishing-a-development-branch` (merge commit, no squash/rebase).
