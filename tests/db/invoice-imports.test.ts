import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, withRollback, type TestDb } from "./harness";
import { rpcs, service, type Line } from "./sales-rpcs";

const MIGRATION = path.resolve(__dirname, "../../supabase/migrations/0023_invoice_imports.sql");
const NOT_PENDING = "Esta importación ya no está pendiente.";

type Invoice = {
  status: string;
  source: string;
  order_id: string | null;
  import_id: string | null;
  number: string;
  currency: string;
  salesperson_id: string | null;
  subtotal: string;
  tax_total: string;
  total: string;
  amount_paid: string;
};

describe("migration 0023: invoice imports", () => {
  let t: TestDb;
  let admin: string;
  let invoicer: string;
  let otherInvoicer: string;
  let seller: string;
  let n = 0;
  const r = rpcs(() => t);

  const start = async (userId: string, name = "factura.pdf", size = 1024) =>
    t.as(userId, async (tx) =>
      (
        await tx.query<{ import_id: string; storage_path: string; stale_paths: string[] }>(
          "select * from public.start_invoice_import($1, $2)",
          [name, size],
        )
      ).rows[0]!,
    );
  const confirm = (
    userId: string,
    importId: string,
    invoice: Record<string, unknown>,
    lines: Line[] = [service(1, 100, 21)],
    payment: Record<string, unknown> | null = null,
  ) =>
    r.call<string>(userId, "public.confirm_invoice_import($1, $2::jsonb, $3::jsonb, $4::jsonb)", [
      importId,
      JSON.stringify(invoice),
      JSON.stringify(lines),
      payment && JSON.stringify(payment),
    ]);
  const invoiceData = (extra: Record<string, unknown> = {}) => ({
    number: `F-${++n}`,
    issue_date: "2026-11-01",
    due_date: "2026-12-01",
    customer_name: "Cliente Importado SL",
    ...extra,
  });
  const invoice = async (id: string) =>
    (await t.db.query<Invoice>("select * from public.invoices where id = $1", [id])).rows[0]!;
  const importRow = async (id: string) =>
    (
      await t.db.query<{ status: string; invoice_id: string | null; decided_by: string | null }>(
        "select status, invoice_id, decided_by from public.invoice_imports where id = $1",
        [id],
      )
    ).rows[0]!;

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    invoicer = await t.createUser({
      email: "invoicer@test.dev",
      flags: { sales_enabled: true, can_manage_invoices: true },
    });
    otherInvoicer = await t.createUser({
      email: "invoicer2@test.dev",
      flags: { sales_enabled: true, can_manage_invoices: true },
    });
    seller = await t.createUser({ email: "seller@test.dev", flags: { sales_enabled: true } });
  });
  afterAll(async () => {
    await t.close();
  });

  it("migration applies on top of 0022", async () => {
    const { rows } = await t.db.query<{ id: string; public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      "select id, public, file_size_limit::text, allowed_mime_types from storage.buckets where id = 'invoice-imports'",
    );
    expect(rows[0]).toEqual({
      id: "invoice-imports",
      public: false,
      file_size_limit: "10485760",
      allowed_mime_types: ["application/pdf"],
    });
    const columns = await t.db.query<{ column_name: string; is_nullable: string }>(
      "select column_name, is_nullable from information_schema.columns where table_name = 'invoices' and column_name in ('order_id', 'source', 'import_id') order by column_name",
    );
    expect(columns.rows).toEqual([
      { column_name: "import_id", is_nullable: "YES" },
      { column_name: "order_id", is_nullable: "YES" },
      { column_name: "source", is_nullable: "NO" },
    ]);
    // confirm_invoice_import maps a unique violation on these two names (and only these) to the duplicate message.
    const indexes = await t.db.query<{ name: string }>(
      "select indexrelid::regclass::text as name from pg_index where indrelid = 'public.invoices'::regclass and indisunique and indexrelid::regclass::text like 'invoices_number%' order by 1",
    );
    expect(indexes.rows.map((i) => i.name)).toEqual(["invoices_number_key", "invoices_number_normalized_key"]);
  });

  it("is idempotent when applied again", async () => {
    await withRollback(t.db, async () => {
      await t.db.exec(fs.readFileSync(MIGRATION, "utf8"));
    });
  });

  it("start returns the import id and its storage path", async () => {
    const started = await start(invoicer);
    expect(started.storage_path).toBe(`${started.import_id}/source.pdf`);
    expect(await importRow(started.import_id)).toMatchObject({ status: "PENDING", invoice_id: null });
  });

  it("confirm creates an ISSUED IMPORT invoice with lines and totals", async () => {
    const { import_id } = await start(invoicer);
    const id = await confirm(invoicer, import_id, invoiceData({ number: "  IMP-0001 " }), [
      service(2, 100, 21),
      service(1, 50, 21),
    ]);
    expect(await invoice(id)).toMatchObject({
      status: "ISSUED",
      source: "IMPORT",
      order_id: null,
      import_id,
      number: "IMP-0001",
      currency: "EUR",
      salesperson_id: invoicer,
      subtotal: "250.00",
      tax_total: "52.50",
      total: "302.50",
    });
    const lines = await t.db.query<{ position: number; line_total: string }>(
      "select position, line_total::text from public.invoice_lines where invoice_id = $1 order by position",
      [id],
    );
    expect(lines.rows).toEqual([
      { position: 0, line_total: "242.00" },
      { position: 1, line_total: "60.50" },
    ]);
    expect(await importRow(import_id)).toEqual({ status: "CONFIRMED", invoice_id: id, decided_by: invoicer });
  });

  it("confirm is idempotent", async () => {
    const { import_id } = await start(invoicer);
    const data = invoiceData();
    const first = await confirm(invoicer, import_id, data);
    expect(await confirm(invoicer, import_id, data)).toBe(first);
    const { rows } = await t.db.query<{ n: number }>("select count(*)::int as n from public.invoices where import_id = $1", [
      import_id,
    ]);
    expect(rows[0]!.n).toBe(1);
  });

  it("rejects duplicate number case-insensitively", async () => {
    const { import_id: first } = await start(invoicer);
    await confirm(invoicer, first, invoiceData({ number: "DUP-1" }));
    const { import_id } = await start(invoicer);
    await expect(confirm(invoicer, import_id, invoiceData({ number: " dup-1 " }))).rejects.toThrow(
      "Ya existe una factura con ese número.",
    );
  });

  it("rejects a free CRM-format number and an existing one as a duplicate", async () => {
    const { import_id } = await start(invoicer);
    await expect(confirm(invoicer, import_id, invoiceData({ number: "inv-2099-0001" }))).rejects.toThrow(
      "Ese número pertenece a la numeración del CRM.",
    );
    const { orderId } = await r.newOrder(admin, [service(1, 10)]);
    const orderInvoice = await r.createInvoice(admin, orderId);
    const { number } = await invoice(orderInvoice);
    await expect(confirm(invoicer, import_id, invoiceData({ number }))).rejects.toThrow(
      "Ya existe una factura con ese número.",
    );
  });

  it("rejects confirming a discarded import", async () => {
    const { import_id, storage_path } = await start(invoicer);
    expect(await r.call<string>(invoicer, "public.discard_invoice_import($1)", [import_id])).toBe(storage_path);
    await expect(confirm(invoicer, import_id, invoiceData())).rejects.toThrow(NOT_PENDING);
    await expect(r.call(invoicer, "public.discard_invoice_import($1)", [import_id])).rejects.toThrow(NOT_PENDING);
  });

  it("rejects an import without lines or with the due date before the issue date", async () => {
    const { import_id } = await start(invoicer);
    await expect(confirm(invoicer, import_id, invoiceData(), [])).rejects.toThrow("Añade al menos una línea.");
    await expect(confirm(invoicer, import_id, invoiceData({ due_date: "2026-10-01" }))).rejects.toThrow(
      "El vencimiento no puede ser anterior a la emisión",
    );
  });

  it("already paid creates one payment and status PAID", async () => {
    const { import_id } = await start(invoicer);
    const id = await confirm(invoicer, import_id, invoiceData(), [service(2, 100, 21)], {
      payment_date: "2026-11-05",
      method: "CARD",
    });
    expect(await invoice(id)).toMatchObject({ status: "PAID", amount_paid: "242.00" });
    const { rows } = await t.db.query<{ amount: string; payment_date: string; payment_method: string }>(
      "select amount::text, payment_date::text, payment_method::text from public.payments where invoice_id = $1",
      [id],
    );
    expect(rows).toEqual([{ amount: "242.00", payment_date: "2026-11-05", payment_method: "CARD" }]);
  });

  it("rejects payment date before issue", async () => {
    const { import_id } = await start(invoicer);
    await expect(
      confirm(invoicer, import_id, invoiceData(), undefined, { payment_date: "2026-10-31", method: "CASH" }),
    ).rejects.toThrow("La fecha de cobro no puede ser anterior a la emisión.");
    await expect(
      confirm(invoicer, import_id, invoiceData(), undefined, { payment_date: "2999-01-01", method: "CASH" }),
    ).rejects.toThrow("La fecha de cobro no puede ser posterior a hoy.");
  });

  it("non-admin cannot set another salesperson", async () => {
    const { import_id } = await start(invoicer);
    await expect(confirm(invoicer, import_id, invoiceData({ salesperson_id: seller }))).rejects.toThrow(
      "Solo un administrador puede asignar otro comercial",
    );
    const { import_id: adminImport } = await start(admin);
    const id = await confirm(admin, adminImport, invoiceData({ salesperson_id: seller }));
    expect((await invoice(id)).salesperson_id).toBe(seller);
  });

  it("other users cannot see or confirm", async () => {
    const { import_id } = await start(invoicer);
    const visible = (userId: string) =>
      t.as(userId, async (tx) =>
        (await tx.query("select id from public.invoice_imports where id = $1", [import_id])).rows.length,
      );
    expect(await visible(invoicer)).toBe(1);
    expect(await visible(admin)).toBe(1);
    expect(await visible(otherInvoicer)).toBe(0);
    await expect(confirm(otherInvoicer, import_id, invoiceData())).rejects.toThrow("Importación no encontrada.");
    await expect(r.call(otherInvoicer, "public.discard_invoice_import($1)", [import_id])).rejects.toThrow(
      "Importación no encontrada.",
    );
    await expect(
      t.as(invoicer, (tx) => tx.query("update public.invoice_imports set status = 'CONFIRMED' where id = $1", [import_id])),
    ).rejects.toThrow(/permission denied/);
  });

  it("user without can_manage_invoices cannot start", async () => {
    await expect(start(seller)).rejects.toThrow("No tienes permiso para gestionar facturas");
    await expect(start(invoicer, "factura.pdf", 10485761)).rejects.toThrow("El PDF está vacío o supera los 10 MB.");
    await expect(start(invoicer, "factura.pdf", 0)).rejects.toThrow("El PDF está vacío o supera los 10 MB.");
  });

  it("records the extraction only on a pending import of its owner", async () => {
    const { import_id } = await start(invoicer);
    const record = (userId: string) =>
      r.call(userId, "public.record_invoice_import_extraction($1, $2::jsonb, 'gemini', 100, 20, null)", [
        import_id,
        JSON.stringify({ number: "A-1" }),
      ]);
    await expect(record(otherInvoicer)).rejects.toThrow("Importación no encontrada.");
    await record(invoicer);
    const { rows } = await t.db.query<{ extraction: unknown; model: string; input_tokens: number }>(
      "select extraction, model, input_tokens from public.invoice_imports where id = $1",
      [import_id],
    );
    expect(rows[0]).toEqual({ extraction: { number: "A-1" }, model: "gemini", input_tokens: 100 });
    await r.call(invoicer, "public.discard_invoice_import($1)", [import_id]);
    await expect(record(invoicer)).rejects.toThrow(NOT_PENDING);
  });

  it("start discards PENDING imports older than 7 days and returns their paths", async () => {
    const old = await start(otherInvoicer);
    const recent = await start(otherInvoicer);
    await t.db.query("update public.invoice_imports set created_at = now() - interval '8 days' where id = $1", [
      old.import_id,
    ]);
    const started = await start(invoicer);
    expect(started.stale_paths).toEqual([old.storage_path]);
    expect((await importRow(old.import_id)).status).toBe("DISCARDED");
    expect((await importRow(recent.import_id)).status).toBe("PENDING");
    expect((await start(invoicer)).stale_paths).toEqual([]);
  });

  it("cancel_invoice works on an imported invoice", async () => {
    const { import_id } = await start(invoicer);
    const id = await confirm(invoicer, import_id, invoiceData());
    await r.call(admin, "public.cancel_invoice($1, 'Duplicada')", [id]);
    expect((await invoice(id)).status).toBe("CANCELLED");
  });

  it("payments on an imported invoice update its status", async () => {
    const { import_id } = await start(invoicer);
    const id = await confirm(invoicer, import_id, invoiceData(), [service(1, 100, 21)]);
    await r.registerPayment(invoicer, id, 21);
    expect((await invoice(id)).status).toBe("PARTIALLY_PAID");
  });

  it("order invoices still require order_id", async () => {
    await expect(
      withRollback(t.db, () =>
        t.db.query(
          "insert into public.invoices (number, customer_name, due_date, source) values ('X-ORDER-1', 'Acme', current_date, 'ORDER')",
        ),
      ),
    ).rejects.toThrow(/invoices_source_order_chk/);
  });

  it("imported invoices cannot have an order_id", async () => {
    const { orderId } = await r.newOrder(admin, [service(1, 10)]);
    await expect(
      withRollback(t.db, () =>
        t.db.query(
          "insert into public.invoices (number, customer_name, due_date, source, order_id) values ('X-IMPORT-1', 'Acme', current_date, 'IMPORT', $1)",
          [orderId],
        ),
      ),
    ).rejects.toThrow(/invoices_source_order_chk/);
  });

  it("admin can record and discard another user's import", async () => {
    const { import_id, storage_path } = await start(invoicer);
    await r.call(admin, "public.record_invoice_import_extraction($1, null, null, null, null, 'timeout')", [import_id]);
    const { rows } = await t.db.query<{ error: string }>("select error from public.invoice_imports where id = $1", [
      import_id,
    ]);
    expect(rows[0]!.error).toBe("timeout");
    expect(await r.call<string>(admin, "public.discard_invoice_import($1)", [import_id])).toBe(storage_path);
    expect(await importRow(import_id)).toMatchObject({ status: "DISCARDED", decided_by: admin });
  });

  it("keeps the RPCs closed to anon", async () => {
    const { rows } = await t.db.query<{ name: string; anon: boolean; authenticated: boolean }>(
      `select p.proname as name,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as authenticated
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and p.proname in ('start_invoice_import', 'record_invoice_import_extraction', 'discard_invoice_import',
                            'confirm_invoice_import', 'cancel_invoice')
        order by p.proname`,
    );
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(row).toMatchObject({ anon: false, authenticated: true });
  });

  it("confirm and save_quote resolve the customer from a contact and its company", async () => {
    const { rows } = await t.db.query<{ company_id: string; contact_id: string }>(
      `with c as (insert into public.companies (name, normalized_name, tax_id) values ('Helpers SL', 'helpers sl', 'B123')
                  returning id)
       insert into public.contacts (first_name, last_name, email, normalized_email, company_id)
       select 'Eva', 'Ruiz', 'eva@test.dev', 'eva@test.dev', id from c
       returning company_id, id as contact_id`,
    );
    const { company_id, contact_id } = rows[0]!;
    const { import_id } = await start(invoicer);
    const id = await confirm(invoicer, import_id, invoiceData({ customer_name: null, contact_id }));
    expect(await invoice(id)).toMatchObject({ company_id, customer_name: "Helpers SL", customer_tax_id: "B123" });

    const quoteId = await r.saveQuote(admin, { contact_id }, [service(1, 10)]);
    const quote = (
      await t.db.query("select company_id, customer_name, customer_tax_id, customer_email from public.sales_quotes where id = $1", [
        quoteId,
      ])
    ).rows[0];
    expect(quote).toEqual({ company_id, customer_name: "Helpers SL", customer_tax_id: "B123", customer_email: "eva@test.dev" });
  });

  it("confirm and save_quote compose the same fallback address from the linked company", async () => {
    const { rows } = await t.db.query<{ company_id: string }>(
      `insert into public.companies (name, normalized_name, address, postal_code, city, country)
       values ('Address SL', 'address sl', 'Calle Mayor 1', '28001', 'Madrid', 'España') returning id as company_id`,
    );
    const { company_id } = rows[0]!;
    const expected = "Calle Mayor 1, 28001 Madrid, España";

    const { import_id } = await start(invoicer);
    const id = await confirm(invoicer, import_id, invoiceData({ company_id }));
    expect(await invoice(id)).toMatchObject({ customer_address: expected });
    const printed = await start(invoicer);
    const printedId = await confirm(invoicer, printed.import_id, invoiceData({ company_id, customer_address: "Otra calle 2" }));
    expect(await invoice(printedId)).toMatchObject({ customer_address: "Otra calle 2" });

    const quoteId = await r.saveQuote(admin, { company_id }, [service(1, 10)]);
    const quote = (await t.db.query("select customer_address from public.sales_quotes where id = $1", [quoteId])).rows[0];
    expect(quote).toEqual({ customer_address: expected });
  });

  it("save_quote keeps its customer, salesperson and line messages", async () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    await expect(r.saveQuote(admin, { contact_id: missing }, [service(1, 10)])).rejects.toThrow("Contacto no encontrado");
    await expect(r.saveQuote(admin, { company_id: missing }, [service(1, 10)])).rejects.toThrow("Empresa no encontrada");
    await expect(r.saveQuote(admin, {}, [service(1, 10)])).rejects.toThrow("Indica un cliente");
    await expect(r.saveQuote(admin, { customer_name: "Acme", salesperson_id: invoicer }, [service(1, 10)])).resolves.toBeTruthy();
    const employee = await t.createUser({ email: "employee-helpers@test.dev" });
    await expect(r.saveQuote(admin, { customer_name: "Acme", salesperson_id: employee }, [service(1, 10)])).rejects.toThrow(
      "El comercial seleccionado no puede vender",
    );
    await expect(r.saveQuote(seller, { customer_name: "Acme", salesperson_id: invoicer }, [service(1, 10)])).rejects.toThrow(
      "Solo un administrador puede asignar otro comercial",
    );
    await expect(
      r.saveQuote(admin, { customer_name: "Acme" }, [{ ...service(1, 10), product_id: missing }]),
    ).rejects.toThrow("Producto no encontrado");
    await expect(r.saveQuote(admin, { customer_name: "Acme" }, [{ ...service(1, 10), description: " " }])).rejects.toThrow(
      "Cada línea necesita una descripción",
    );
    await expect(r.saveQuote(admin, { customer_name: "Acme" }, [service(1, -1)])).rejects.toThrow(
      "El precio de cada línea no puede ser negativo",
    );
    await expect(r.saveQuote(admin, { customer_name: "Acme" }, [service(1, 10, 101)])).rejects.toThrow(
      "El descuento y el IVA deben estar entre 0 y 100",
    );
  });

  it("keeps the shared sales helpers internal", async () => {
    const { rows } = await t.db.query<{ name: string; anon: boolean; authenticated: boolean }>(
      `select p.proname as name,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as authenticated
         from pg_proc p
        where p.pronamespace = 'private'::regnamespace
          and p.proname in ('sales_validate_lines', 'sales_resolve_customer', 'sales_check_salesperson')`,
    );
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row).toMatchObject({ anon: false, authenticated: false });
  });
});
