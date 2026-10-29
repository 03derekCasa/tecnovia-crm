import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./harness";

describe("sales migration section 2: documents, lines, calculations", () => {
  let t: TestDb;
  let sellerA: string;
  let sellerB: string;
  let employee: string;
  let invoicer: string;
  let n = 0;

  const one = async <R extends object>(sql: string, params: unknown[] = []) =>
    (await t.db.query<R>(sql, params)).rows[0]!;

  const newQuote = async (salespeople: { salesperson?: string; createdBy?: string } = {}) =>
    (
      await one<{ id: string }>(
        `insert into public.sales_quotes (number, customer_name, valid_until, salesperson_id, created_by)
         values ($1, 'Acme', current_date + 30, $2, $3) returning id`,
        [`Q-T-${++n}`, salespeople.salesperson ?? null, salespeople.createdBy ?? null],
      )
    ).id;

  const addLine = (quoteId: string, quantity: number, price: number, discount: number, tax: number) =>
    one<Record<string, string>>(
      `insert into public.sales_quote_lines (quote_id, description, quantity, unit_price, discount_percent, tax_rate)
       values ($1, 'Item', $2, $3, $4, $5) returning *`,
      [quoteId, quantity, price, discount, tax],
    );

  const header = (table: string, id: string) =>
    one<Record<string, string>>(`select * from public.${table} where id = $1`, [id]);

  /** Quote -> order -> issued invoice of 1000 (one line, no tax). */
  const newInvoice = async () => {
    const quoteId = await newQuote();
    const { id: orderId } = await one<{ id: string }>(
      "insert into public.sales_orders (number, customer_name, quote_id) values ($1, 'Acme', $2) returning id",
      [`SO-T-${++n}`, quoteId],
    );
    const { id } = await one<{ id: string }>(
      `insert into public.invoices (number, customer_name, order_id, due_date)
       values ($1, 'Acme', $2, current_date + 30) returning id`,
      [`INV-T-${++n}`, orderId],
    );
    await t.db.query(
      `insert into public.invoice_lines (invoice_id, description, quantity, unit_price, tax_rate)
       values ($1, 'Service', 1, 1000, 0)`,
      [id],
    );
    return id;
  };

  const count = (userId: string, table: string) =>
    t.as(userId, async (tx) => (await tx.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n);

  beforeAll(async () => {
    t = await createTestDb();
    sellerA = await t.createUser({ email: "a@test.dev", flags: { sales_enabled: true } });
    sellerB = await t.createUser({ email: "b@test.dev", flags: { sales_enabled: true } });
    employee = await t.createUser({ email: "emp@test.dev" });
    invoicer = await t.createUser({
      email: "inv@test.dev",
      flags: { sales_enabled: true, can_manage_invoices: true },
    });
  });
  afterAll(async () => {
    await t.close();
  });

  it("computes line amounts with per-line rounding", async () => {
    const line = await addLine(await newQuote(), 1.5, 10, 10, 21);
    expect(line).toMatchObject({
      line_discount: "1.50",
      line_subtotal: "13.50",
      line_tax: "2.84",
      line_total: "16.34",
    });
  });

  it("rounds a gross amount with more than two decimals before subtracting the discount", async () => {
    const line = await addLine(await newQuote(), 0.333, 10.01, 7.5, 21);
    expect(line).toMatchObject({
      line_discount: "0.25",
      line_subtotal: "3.08",
      line_tax: "0.65",
      line_total: "3.73",
    });
  });

  it("recomputes the header after a single multi-row insert", async () => {
    const quoteId = await newQuote();
    await t.db.query(
      `insert into public.sales_quote_lines (quote_id, description, quantity, unit_price, discount_percent, tax_rate)
       values ($1, 'A', 1, 100, 0, 21), ($1, 'B', 2, 50, 10, 10), ($1, 'C', 1, 20, 0, 0)`,
      [quoteId],
    );
    expect(await header("sales_quotes", quoteId)).toMatchObject({
      subtotal: "210.00",
      discount_total: "10.00",
      tax_total: "30.00",
      total: "240.00",
    });
  });

  it("deletes a quote together with its lines", async () => {
    const quoteId = await newQuote();
    await addLine(quoteId, 1, 10, 0, 21);
    await t.db.query("delete from public.sales_quotes where id = $1", [quoteId]);
    const { n } = await one<{ n: number }>(
      "select count(*)::int as n from public.sales_quote_lines where quote_id = $1",
      [quoteId],
    );
    expect(n).toBe(0);
  });

  it("recomputes the old invoice when a payment moves to another invoice or is deleted", async () => {
    const first = await newInvoice();
    const second = await newInvoice();
    const { id: paymentId } = await one<{ id: string }>(
      "insert into public.payments (invoice_id, amount, payment_method) values ($1, 300, 'CASH') returning id",
      [first],
    );
    await t.db.query("update public.payments set invoice_id = $2 where id = $1", [paymentId, second]);
    expect(await header("invoices", first)).toMatchObject({ amount_paid: "0.00", status: "ISSUED" });
    expect(await header("invoices", second)).toMatchObject({ amount_paid: "300.00", status: "PARTIALLY_PAID" });

    await t.db.query("delete from public.payments where id = $1", [paymentId]);
    expect(await header("invoices", second)).toMatchObject({ amount_paid: "0.00", status: "ISSUED" });
  });

  it("keeps a cancelled invoice cancelled when its payments change", async () => {
    const invoiceId = await newInvoice();
    await t.db.query("update public.invoices set status = 'CANCELLED' where id = $1", [invoiceId]);
    const { id: paymentId } = await one<{ id: string }>(
      "insert into public.payments (invoice_id, amount, payment_method) values ($1, 100, 'CASH') returning id",
      [invoiceId],
    );
    expect((await header("invoices", invoiceId)).status).toBe("CANCELLED");
    await t.db.query("update public.payments set voided_at = now() where id = $1", [paymentId]);
    expect((await header("invoices", invoiceId)).status).toBe("CANCELLED");
  });

  it("recomputes the header on insert, update and delete of lines", async () => {
    const quoteId = await newQuote();
    await addLine(quoteId, 1, 100, 0, 21);
    await addLine(quoteId, 2, 50, 10, 10);
    await addLine(quoteId, 3, 33.33, 0, 4);
    const last = await addLine(quoteId, 1, 20, 0, 0);
    expect(await header("sales_quotes", quoteId)).toMatchObject({
      subtotal: "309.99",
      discount_total: "10.00",
      tax_total: "34.00",
      total: "343.99",
    });

    await t.db.query("update public.sales_quote_lines set quantity = 2 where id = $1", [last.id]);
    expect(await header("sales_quotes", quoteId)).toMatchObject({ subtotal: "329.99", total: "363.99" });

    await t.db.query("delete from public.sales_quote_lines where id = $1", [last.id]);
    expect(await header("sales_quotes", quoteId)).toMatchObject({
      subtotal: "289.99",
      tax_total: "34.00",
      total: "323.99",
    });
  });

  it("rejects a zero quantity and a discount above 100", async () => {
    const quoteId = await newQuote();
    await expect(addLine(quoteId, 0, 10, 0, 21)).rejects.toThrow(/check/i);
    await expect(addLine(quoteId, 1, 10, 101, 21)).rejects.toThrow(/check/i);
  });

  it("keeps quote lines and totals when the product price or status changes", async () => {
    const { id: productId } = await one<{ id: string }>(
      "insert into public.products (name, sale_price) values ('Cable', 10) returning id",
    );
    const quoteId = await newQuote();
    await t.db.query(
      `insert into public.sales_quote_lines (quote_id, product_id, description, quantity, unit_price, tax_rate)
       values ($1, $2, 'Cable', 2, 10, 21)`,
      [quoteId, productId],
    );
    await t.db.query("update public.products set sale_price = 99, active = false where id = $1", [productId]);
    expect(await header("sales_quotes", quoteId)).toMatchObject({ subtotal: "20.00", total: "24.20" });
    const line = await one<Record<string, string>>(
      "select unit_price, line_total from public.sales_quote_lines where quote_id = $1",
      [quoteId],
    );
    expect(line).toMatchObject({ unit_price: "10.00", line_total: "24.20" });
  });

  it("derives amount_due from total and amount_paid", async () => {
    const invoiceId = await newInvoice();
    expect(await header("invoices", invoiceId)).toMatchObject({
      total: "1000.00",
      amount_paid: "0.00",
      amount_due: "1000.00",
    });
  });

  it("syncs invoice amount_paid and status with payments, ignoring voided ones", async () => {
    const invoiceId = await newInvoice();
    const { id: paymentId } = await one<{ id: string }>(
      "insert into public.payments (invoice_id, amount, payment_method) values ($1, 400, 'CASH') returning id",
      [invoiceId],
    );
    expect(await header("invoices", invoiceId)).toMatchObject({
      amount_paid: "400.00",
      amount_due: "600.00",
      status: "PARTIALLY_PAID",
    });

    await t.db.query("update public.payments set voided_at = now() where id = $1", [paymentId]);
    expect(await header("invoices", invoiceId)).toMatchObject({
      amount_paid: "0.00",
      amount_due: "1000.00",
      status: "ISSUED",
    });

    await t.db.query("insert into public.payments (invoice_id, amount, payment_method) values ($1, 1000, 'CARD')", [
      invoiceId,
    ]);
    expect(await header("invoices", invoiceId)).toMatchObject({ amount_due: "0.00", status: "PAID" });
  });

  it("requires a customer on every document", async () => {
    await expect(
      t.db.query("insert into public.sales_quotes (number, valid_until) values ('Q-T-X', current_date)"),
    ).rejects.toThrow(/customer_chk/i);
  });

  describe("row level security", () => {
    let quoteA: string;
    let quoteB: string;

    beforeAll(async () => {
      quoteA = await newQuote({ salesperson: sellerA, createdBy: sellerA });
      quoteB = await newQuote({ salesperson: sellerB, createdBy: sellerB });
      await addLine(quoteA, 1, 10, 0, 21);
      await addLine(quoteB, 1, 10, 0, 21);
      const invoiceId = await newInvoice();
      await t.db.query("insert into public.payments (invoice_id, amount, payment_method) values ($1, 10, 'CASH')", [
        invoiceId,
      ]);
    });

    const visibleQuotes = (userId: string) =>
      t.as(userId, async (tx) => (await tx.query<{ id: string }>("select id from public.sales_quotes")).rows.map((r) => r.id));

    it("shows a seller only their own quotes and lines", async () => {
      expect(await visibleQuotes(sellerA)).toEqual([quoteA]);
      expect(await count(sellerA, "public.sales_quote_lines")).toBe(1);
    });

    it("shows nothing to an employee without sales_enabled", async () => {
      for (const table of ["sales_quotes", "sales_quote_lines", "sales_orders", "invoices", "payments"]) {
        expect(await count(employee, `public.${table}`)).toBe(0);
      }
    });

    it("hides invoices and payments from sellers without can_manage_invoices", async () => {
      for (const table of ["invoices", "invoice_lines", "payments"]) {
        expect(await count(sellerA, `public.${table}`)).toBe(0);
      }
    });

    it("lets an invoicing user see every document", async () => {
      expect(await visibleQuotes(invoicer)).toEqual(expect.arrayContaining([quoteA, quoteB]));
      expect(await count(invoicer, "public.invoices")).toBeGreaterThan(0);
      expect(await count(invoicer, "public.payments")).toBeGreaterThan(0);
    });

    it("rejects direct writes from authenticated users", async () => {
      await expect(
        t.as(sellerA, (tx) =>
          tx.query("insert into public.sales_quotes (number, customer_name, valid_until) values ('Q-H', 'x', current_date)"),
        ),
      ).rejects.toThrow(/row-level security/i);
      const updated = await t.as(sellerA, (tx) => tx.query("update public.sales_quotes set notes = 'x'"));
      expect(updated.affectedRows).toBe(0);
      const deleted = await t.as(sellerA, (tx) => tx.query("delete from public.sales_quotes"));
      expect(deleted.affectedRows).toBe(0);
    });
  });
});
