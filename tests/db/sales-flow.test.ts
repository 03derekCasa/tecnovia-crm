import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, withRollback, type TestDb } from "./harness";

type Line = {
  product_id?: string;
  description: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  tax_rate: number;
};

const service = (quantity: number, unitPrice: number, taxRate = 0): Line => ({
  description: "Servicio",
  quantity,
  unit_price: unitPrice,
  discount_percent: 0,
  tax_rate: taxRate,
});

/** RPC helpers shared by both suites; every call runs as an authenticated user. */
function rpcs(getDb: () => TestDb) {
  const call = async <R = unknown>(userId: string, sql: string, params: unknown[] = []) =>
    getDb().as(userId, async (tx) => (await tx.query<{ r: R }>(`select ${sql} as r`, params)).rows[0]!.r);

  const saveQuote = (userId: string, quote: Record<string, unknown>, lines: Line[]) =>
    call<string>(userId, "public.save_quote($1::jsonb, $2::jsonb)", [JSON.stringify(quote), JSON.stringify(lines)]);
  const setQuoteStatus = (userId: string, id: string, status: string) =>
    call(userId, "public.set_quote_status($1, $2)", [id, status]);
  const confirmQuote = (userId: string, id: string) => call<string>(userId, "public.confirm_quote($1)", [id]);
  const setOrderStatus = (userId: string, id: string, status: string) =>
    call(userId, "public.set_order_status($1, $2)", [id, status]);
  const createInvoice = (
    userId: string,
    orderId: string,
    lines: { order_line_id: string; quantity: number }[] | null = null,
    issueDate: string | null = null,
    dueDate: string | null = null,
  ) =>
    call<string>(
      userId,
      "public.create_invoice_from_order($1, $2::jsonb, coalesce($3::date, public.sales_today()), $4::date)",
      [orderId, lines && JSON.stringify(lines), issueDate, dueDate],
    );
  const registerPayment = (userId: string, invoiceId: string, amount: number | string, requestId: string | null = null) =>
    call<string>(userId, "public.register_payment($1, $2::numeric, p_request_id => $3::uuid)", [
      invoiceId,
      amount,
      requestId,
    ]);

  /** Draft -> sent -> accepted -> confirmed order. */
  const newOrder = async (userId: string, lines: Line[], quote: Record<string, unknown> = { customer_name: "Acme" }) => {
    const quoteId = await saveQuote(userId, quote, lines);
    await setQuoteStatus(userId, quoteId, "SENT");
    await setQuoteStatus(userId, quoteId, "ACCEPTED");
    return { quoteId, orderId: await confirmQuote(userId, quoteId) };
  };

  return { call, saveQuote, setQuoteStatus, confirmQuote, setOrderStatus, createInvoice, registerPayment, newOrder };
}

describe("sales migration section 3: workflow functions", () => {
  let t: TestDb;
  let admin: string;
  let seller: string;
  let otherSeller: string;
  let invoicer: string;
  let today: string;
  let year: number;
  const r = rpcs(() => t);

  const one = async <R extends object>(sql: string, params: unknown[] = []) =>
    (await t.db.query<R>(sql, params)).rows[0]!;
  const row = (table: string, id: string) =>
    one<Record<string, string | null>>(`select * from public.${table} where id = $1`, [id]);
  const shiftDays = (days: number) =>
    one<{ d: string }>("select to_char(public.sales_today() + $1::int, 'YYYY-MM-DD') as d", [days]).then((x) => x.d);
  const orderLines = async (orderId: string) =>
    (
      await t.db.query<Record<string, string>>(
        "select * from public.sales_order_lines where order_id = $1 order by position",
        [orderId],
      )
    ).rows;

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    seller = await t.createUser({ email: "seller@test.dev", flags: { sales_enabled: true } });
    otherSeller = await t.createUser({ email: "seller2@test.dev", flags: { sales_enabled: true } });
    invoicer = await t.createUser({
      email: "inv@test.dev",
      flags: { sales_enabled: true, can_manage_invoices: true },
    });
    today = await shiftDays(0);
    year = Number(today.slice(0, 4));
  });
  afterAll(async () => {
    await t.close();
  });

  describe("quotes", () => {
    let contactId: string;
    let opportunityId: string;
    let quoteId: string;

    beforeAll(async () => {
      ({ id: contactId } = await one<{ id: string }>(
        `insert into public.contacts (first_name, last_name, email, normalized_email, phone, address, city, postal_code, country)
         values ('Ana', 'López', 'ana@test.dev', 'ana@test.dev', '600111222', 'Calle Mayor 1', 'Madrid', '28001', 'España')
         returning id`,
      ));
      ({ id: opportunityId } = await one<{ id: string }>(
        "insert into public.opportunities (title, stage) values ('Opp', 'NEW') returning id",
      ));
    });

    it("creates a quote with number, defaults, customer snapshot and totals", async () => {
      quoteId = await r.saveQuote(admin, { contact_id: contactId, opportunity_id: opportunityId }, [
        service(2, 100, 21),
        { ...service(1, 50, 10), discount_percent: 10 },
      ]);
      expect(await row("sales_quotes", quoteId)).toMatchObject({
        number: `Q-${year}-0001`,
        status: "DRAFT",
        valid_until: expect.anything(),
        customer_name: "Ana López",
        customer_email: "ana@test.dev",
        customer_phone: "600111222",
        customer_address: "Calle Mayor 1, 28001 Madrid, España",
        salesperson_id: admin,
        created_by: admin,
        subtotal: "245.00",
        discount_total: "5.00",
        tax_total: "46.50",
        total: "291.50",
      });
      const { ok } = await one<{ ok: boolean }>(
        "select valid_until = public.sales_today() + 30 and quote_date = public.sales_today() as ok from public.sales_quotes where id = $1",
        [quoteId],
      );
      expect(ok).toBe(true);
    });

    it("keeps the number and replaces the lines when the draft is edited", async () => {
      const again = await r.saveQuote(admin, { id: quoteId, contact_id: contactId, opportunity_id: opportunityId }, [
        service(3, 10, 0),
      ]);
      expect(again).toBe(quoteId);
      expect(await row("sales_quotes", quoteId)).toMatchObject({ number: `Q-${year}-0001`, total: "30.00" });
      const { n } = await one<{ n: number }>(
        "select count(*)::int as n from public.sales_quote_lines where quote_id = $1",
        [quoteId],
      );
      expect(n).toBe(1);
    });

    it("refuses to send a quote without lines", async () => {
      const empty = await r.saveQuote(admin, { customer_name: "Acme" }, []);
      await expect(r.setQuoteStatus(admin, empty, "SENT")).rejects.toThrow("El presupuesto no tiene líneas");
    });

    it("sends a quote and moves a NEW opportunity to PROPOSITION", async () => {
      await r.setQuoteStatus(admin, quoteId, "SENT");
      const quote = await row("sales_quotes", quoteId);
      expect(quote.status).toBe("SENT");
      expect(quote.sent_at).not.toBeNull();
      expect((await row("opportunities", opportunityId)).stage).toBe("PROPOSITION");
    });

    it("rejects edits of a quote that is not a draft", async () => {
      await expect(r.saveQuote(admin, { id: quoteId, customer_name: "Acme" }, [service(1, 1)])).rejects.toThrow(
        "Solo se pueden editar presupuestos en borrador",
      );
    });

    it("refuses to accept an expired quote", async () => {
      const expired = await r.saveQuote(
        admin,
        { customer_name: "Acme", quote_date: await shiftDays(-10), valid_until: await shiftDays(-1) },
        [service(1, 10)],
      );
      await r.setQuoteStatus(admin, expired, "SENT");
      await expect(r.setQuoteStatus(admin, expired, "ACCEPTED")).rejects.toThrow("El presupuesto ha caducado");
    });

    it("confirms only accepted quotes, idempotently, copying lines and winning the opportunity", async () => {
      await expect(r.confirmQuote(admin, await r.saveQuote(admin, { customer_name: "Acme" }, [service(1, 1)]))).rejects.toThrow(
        "Solo se pueden confirmar presupuestos aceptados",
      );

      await r.setQuoteStatus(admin, quoteId, "ACCEPTED");
      const first = await r.confirmQuote(admin, quoteId);
      const second = await r.confirmQuote(admin, quoteId);
      expect(second).toBe(first);

      const order = await row("sales_orders", first);
      expect(order).toMatchObject({
        number: `SO-${year}-0001`,
        status: "CONFIRMED",
        quote_id: quoteId,
        customer_name: "Ana López",
        total: "30.00",
      });
      const quoteLines = (
        await t.db.query<Record<string, string>>(
          "select description, quantity, unit_price, line_total from public.sales_quote_lines where quote_id = $1",
          [quoteId],
        )
      ).rows;
      expect(
        (await orderLines(first)).map(({ description, quantity, unit_price, line_total }) => ({
          description,
          quantity,
          unit_price,
          line_total,
        })),
      ).toEqual(quoteLines);
      expect(await row("opportunities", opportunityId)).toMatchObject({ stage: "WON", value: "30.00" });
    });

    it("lets a seller act only on their own quotes", async () => {
      await expect(r.setQuoteStatus(seller, quoteId, "CANCELLED")).rejects.toThrow("Presupuesto no encontrado");
      const orphan = await r.saveQuote(admin, { customer_name: "Acme" }, [service(1, 5)]);
      await t.db.query("update public.sales_quotes set created_by = null where id = $1", [orphan]);
      await expect(r.setQuoteStatus(seller, orphan, "CANCELLED")).rejects.toThrow("Presupuesto no encontrado");
      const own = await r.saveQuote(seller, { customer_name: "Acme" }, [service(1, 5)]);
      expect((await row("sales_quotes", own)).salesperson_id).toBe(seller);
      await r.setQuoteStatus(seller, own, "CANCELLED");
      expect((await row("sales_quotes", own)).cancelled_by).toBe(seller);
    });

    it("hides another seller's quotes and orders from save_quote, confirm_quote and set_order_status", async () => {
      const { quoteId: theirQuote, orderId: theirOrder } = await r.newOrder(seller, [service(1, 10)]);
      const draft = await r.saveQuote(seller, { customer_name: "Acme" }, [service(1, 10)]);
      await expect(r.saveQuote(otherSeller, { id: draft, customer_name: "Hack" }, [service(1, 1)])).rejects.toThrow(
        "Presupuesto no encontrado",
      );
      await expect(r.confirmQuote(otherSeller, theirQuote)).rejects.toThrow("Presupuesto no encontrado");
      await expect(r.setOrderStatus(otherSeller, theirOrder, "PROCESSING")).rejects.toThrow("Pedido no encontrado");
    });

    it("lets a seller link only their own opportunities", async () => {
      const { id: adminOpp } = await one<{ id: string }>(
        "insert into public.opportunities (title, stage) values ('Admin opp', 'NEW') returning id",
      );
      const { id: ownOpp } = await one<{ id: string }>(
        "insert into public.opportunities (title, stage, owner_id) values ('Own opp', 'NEW', $1) returning id",
        [seller],
      );
      for (const id of [adminOpp, "00000000-0000-0000-0000-000000000000"]) {
        await expect(r.saveQuote(seller, { customer_name: "Acme", opportunity_id: id }, [service(1, 1)])).rejects.toThrow(
          "Oportunidad no encontrada",
        );
      }
      const quote = await r.saveQuote(seller, { customer_name: "Acme", opportunity_id: ownOpp }, [service(1, 1)]);
      await r.setQuoteStatus(seller, quote, "SENT");
      expect((await row("opportunities", ownOpp)).stage).toBe("PROPOSITION");
      expect((await row("opportunities", adminOpp)).stage).toBe("NEW");
    });

    it("lets only an admin assign another salesperson", async () => {
      await expect(r.saveQuote(seller, { customer_name: "Acme", salesperson_id: admin }, [service(1, 1)])).rejects.toThrow(
        "Solo un administrador puede asignar otro comercial",
      );
      const assigned = await r.saveQuote(admin, { customer_name: "Acme", salesperson_id: seller }, [service(1, 1)]);
      expect((await row("sales_quotes", assigned)).salesperson_id).toBe(seller);
    });

    it("returns the same quote for a repeated request_id", async () => {
      const requestId = "11111111-1111-4111-8111-111111111111";
      const first = await r.saveQuote(seller, { customer_name: "Acme", request_id: requestId }, [service(1, 1)]);
      const second = await r.saveQuote(seller, { customer_name: "Acme", request_id: requestId }, [service(1, 1)]);
      expect(second).toBe(first);
      const { n } = await one<{ n: number }>("select count(*)::int as n from public.sales_quotes where request_id = $1", [
        requestId,
      ]);
      expect(n).toBe(1);
    });

    it("rejects line quantities with more than three decimals", async () => {
      await expect(r.saveQuote(admin, { customer_name: "Acme" }, [service(1.0001, 1)])).rejects.toThrow(
        "La cantidad no puede tener más de tres decimales",
      );
    });
  });

  describe("orders and stock", () => {
    let productId: string;

    beforeAll(async () => {
      ({ id: productId } = await one<{ id: string }>(
        "insert into public.products (name, sale_price, stock_quantity) values ('Router', 50, 10) returning id",
      ));
    });

    const stock = async () => (await row("products", productId)).stock_quantity;

    it("decrements tracked stock once on delivery and restores it on cancel", async () => {
      const { orderId } = await r.newOrder(admin, [{ ...service(2, 50, 21), product_id: productId }]);
      await r.setOrderStatus(admin, orderId, "PROCESSING");
      await r.setOrderStatus(admin, orderId, "READY");
      await r.setOrderStatus(admin, orderId, "DELIVERED");
      expect((await row("sales_orders", orderId)).delivered_at).not.toBeNull();
      expect(await stock()).toBe("8.000");

      await r.setOrderStatus(admin, orderId, "DELIVERED");
      expect(await stock()).toBe("8.000");

      await r.setOrderStatus(admin, orderId, "CANCELLED");
      expect((await row("sales_orders", orderId)).status).toBe("CANCELLED");
      expect(await stock()).toBe("10.000");
    });

    it("rejects backwards moves of the order workflow", async () => {
      const { orderId } = await r.newOrder(admin, [service(1, 10)]);
      await r.setOrderStatus(admin, orderId, "READY");
      await expect(r.setOrderStatus(admin, orderId, "PROCESSING")).rejects.toThrow("Cambio de estado no permitido");
    });
  });

  describe("invoices and payments", () => {
    let orderId: string;
    let lineId: string;
    let firstInvoice: string;

    beforeAll(async () => {
      ({ orderId } = await r.newOrder(admin, [service(2, 500)]));
      lineId = (await orderLines(orderId))[0]!.id!;
    });

    it("requires invoice permission", async () => {
      await expect(r.createInvoice(seller, orderId)).rejects.toThrow("No tienes permiso para gestionar facturas");
    });

    it("rejects quantities above the remaining one", async () => {
      await expect(r.createInvoice(admin, orderId, [{ order_line_id: lineId, quantity: 3 }])).rejects.toThrow(
        "La cantidad a facturar supera la pendiente",
      );
    });

    it("invoices partially and then the remaining quantity", async () => {
      firstInvoice = await r.createInvoice(admin, orderId, [{ order_line_id: lineId, quantity: 1 }]);
      expect(await row("invoices", firstInvoice)).toMatchObject({
        number: `INV-${year}-0001`,
        status: "ISSUED",
        total: "500.00",
      });
      const { ok } = await one<{ ok: boolean }>(
        "select due_date = issue_date + 30 and issue_date = public.sales_today() as ok from public.invoices where id = $1",
        [firstInvoice],
      );
      expect(ok).toBe(true);
      expect((await row("sales_orders", orderId)).status).toBe("PARTIALLY_INVOICED");

      const second = await r.createInvoice(admin, orderId);
      expect((await row("invoices", second)).total).toBe("500.00");
      expect((await row("sales_orders", orderId)).status).toBe("INVOICED");
      expect((await orderLines(orderId))[0]!.quantity_invoiced).toBe("2.000");

      await expect(r.createInvoice(admin, orderId)).rejects.toThrow("El pedido ya está totalmente facturado");
    });

    it("refuses to cancel an order with active invoices", async () => {
      await expect(r.setOrderStatus(admin, orderId, "CANCELLED")).rejects.toThrow(
        "No se puede cancelar un pedido con facturas activas",
      );
    });

    it("creates zero-total invoices as PAID", async () => {
      const { orderId: freeOrder } = await r.newOrder(admin, [service(1, 0)]);
      const invoiceId = await r.createInvoice(invoicer, freeOrder);
      expect(await row("invoices", invoiceId)).toMatchObject({ status: "PAID", total: "0.00", amount_due: "0.00" });
    });

    it("registers partial and full payments and rejects overpayments", async () => {
      const { orderId: payOrder } = await r.newOrder(admin, [service(1, 1000)]);
      const invoiceId = await r.createInvoice(invoicer, payOrder);

      await r.registerPayment(invoicer, invoiceId, 400);
      expect(await row("invoices", invoiceId)).toMatchObject({ status: "PARTIALLY_PAID", amount_due: "600.00" });

      await expect(r.registerPayment(invoicer, invoiceId, "600.001")).rejects.toThrow(
        "El pago supera el importe pendiente (600,00 €)",
      );
      await r.registerPayment(invoicer, invoiceId, 600);
      expect(await row("invoices", invoiceId)).toMatchObject({ status: "PAID", amount_due: "0.00" });
      await expect(r.registerPayment(invoicer, invoiceId, 1)).rejects.toThrow("La factura ya está pagada");
    });

    it("cancels an invoice only as admin and without payments, releasing the order quantity", async () => {
      const { orderId: payOrder } = await r.newOrder(admin, [service(1, 100)]);
      const paid = await r.createInvoice(admin, payOrder);
      const paymentId = await r.registerPayment(admin, paid, 50);

      await expect(r.call(invoicer, "public.cancel_invoice($1, 'x')", [paid])).rejects.toThrow(
        "Solo un administrador puede cancelar facturas",
      );
      await expect(r.call(admin, "public.cancel_invoice($1, 'x')", [paid])).rejects.toThrow(
        "La factura tiene pagos registrados",
      );

      await r.call(admin, "public.void_payment($1, 'Error')", [paymentId]);
      expect(await row("invoices", paid)).toMatchObject({ status: "ISSUED", amount_paid: "0.00" });

      await r.call(admin, "public.cancel_invoice($1, 'Duplicada')", [paid]);
      expect(await row("invoices", paid)).toMatchObject({ status: "CANCELLED", cancel_reason: "Duplicada" });
      expect((await orderLines(payOrder))[0]!.quantity_invoiced).toBe("0.000");
      expect((await row("sales_orders", payOrder)).status).toBe("CONFIRMED");

      await expect(r.registerPayment(admin, paid, 10)).rejects.toThrow(
        "No se pueden registrar pagos en una factura cancelada",
      );
    });

    it("only records the delivery once invoicing has started", async () => {
      const { orderId: partOrder } = await r.newOrder(admin, [service(2, 10)]);
      const partLine = (await orderLines(partOrder))[0]!.id!;
      await expect(r.createInvoice(admin, partOrder, [{ order_line_id: partLine, quantity: 0.0005 }])).rejects.toThrow(
        "La cantidad no puede tener más de tres decimales",
      );
      await r.createInvoice(admin, partOrder, [{ order_line_id: partLine, quantity: 1 }]);

      await expect(r.setOrderStatus(admin, partOrder, "PROCESSING")).rejects.toThrow("Cambio de estado no permitido");
      await r.setOrderStatus(admin, partOrder, "DELIVERED");
      const order = await row("sales_orders", partOrder);
      expect(order.status).toBe("PARTIALLY_INVOICED");
      expect(order.delivered_at).not.toBeNull();
    });

    it("returns the same payment for a repeated request_id on the same invoice only", async () => {
      const requestId = "22222222-2222-4222-8222-222222222222";
      const { orderId: payOrder } = await r.newOrder(admin, [service(1, 100)]);
      const invoiceId = await r.createInvoice(admin, payOrder);
      const first = await r.registerPayment(admin, invoiceId, 100, requestId);
      const second = await r.registerPayment(admin, invoiceId, 100, requestId);
      expect(second).toBe(first);
      expect(await row("invoices", invoiceId)).toMatchObject({ status: "PAID", amount_paid: "100.00" });

      const { orderId: otherOrder } = await r.newOrder(admin, [service(1, 100)]);
      const otherInvoice = await r.createInvoice(admin, otherOrder);
      await expect(r.registerPayment(admin, otherInvoice, 10, requestId)).rejects.toThrow(
        "La solicitud ya se usó para otro documento",
      );
    });

    it("lets only an admin void payments", async () => {
      const { orderId: payOrder } = await r.newOrder(admin, [service(1, 100)]);
      const invoiceId = await r.createInvoice(admin, payOrder);
      const paymentId = await r.registerPayment(invoicer, invoiceId, 100);
      await expect(r.call(invoicer, "public.void_payment($1, 'x')", [paymentId])).rejects.toThrow(
        "Solo un administrador puede anular pagos",
      );
    });
  });

  it("keeps the RPCs closed to anon and the internal helpers closed to authenticated", async () => {
    await withRollback(t.db, async () => {
      await t.db.exec("SET LOCAL ROLE anon");
      await expect(t.db.query("select public.sales_report()")).rejects.toThrow(/permission denied/i);
    });
    await expect(
      t.as(admin, (tx) => tx.query("select public.sales_refresh_order_status(gen_random_uuid())")),
    ).rejects.toThrow(/permission denied/i);
  });

  it("0008 applies inside a rolled-back transaction on a 0007 database", async () => {
    const base = await createTestDb({ through: "0007" });
    try {
      const sql = fs.readFileSync(path.resolve(__dirname, "../../supabase/migrations/0008_sales_module.sql"), "utf8");
      await withRollback(base.db, async () => {
        await base.db.exec(sql);
        const { rows } = await base.db.query<{ t: string | null }>("select to_regclass('public.sales_quotes')::text as t");
        expect(rows[0]!.t).toBe("sales_quotes");
      });
      const { rows } = await base.db.query<{ t: string | null }>("select to_regclass('public.sales_quotes')::text as t");
      expect(rows[0]!.t).toBeNull();
    } finally {
      await base.close();
    }
  });
});

describe("sales_report", () => {
  let t: TestDb;
  let admin: string;
  let seller: string;
  const r = rpcs(() => t);

  type Report = {
    kpis: Record<string, number>;
    monthly: { month: string; invoiced: number }[];
    by_salesperson: { id: string | null; name: string; invoiced: number }[];
    by_customer: { contact_id: string | null; company_id: string | null; name: string; invoiced: number }[];
    top_products: { product_id: string | null; description: string; quantity: number; revenue: number }[];
    collected_vs_pending: { collected: number; pending: number };
  };
  const report = (userId: string) => r.call<Report>(userId, "public.sales_report()");

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    seller = await t.createUser({ email: "seller@test.dev", flags: { sales_enabled: true } });
    const daysAgo = async (n: number) =>
      (await t.db.query<{ d: string }>("select to_char(public.sales_today() - $1::int, 'YYYY-MM-DD') as d", [n])).rows[0]!
        .d;

    await t.db.exec(`
      update public.profiles set first_name = 'Ada', last_name = 'Admin' where email = 'admin@test.dev';
      insert into public.opportunities (title, stage, value, owner_id)
        select 'Open', 'QUALIFIED', 750, id from public.profiles where email = 'admin@test.dev';
    `);

    // Open quotes: one per user.
    await r.saveQuote(seller, { customer_name: "Acme" }, [service(1, 100, 21)]);
    await r.saveQuote(admin, { customer_name: "Acme" }, [service(1, 200)]);

    // Admin order of 1000 invoiced in two halves: this month (200 paid) and 40 days ago (overdue).
    const { orderId } = await r.newOrder(admin, [service(2, 500)]);
    const lineId = (
      await t.db.query<{ id: string }>("select id from public.sales_order_lines where order_id = $1", [orderId])
    ).rows[0]!.id;
    const current = await r.createInvoice(admin, orderId, [{ order_line_id: lineId, quantity: 1 }]);
    await r.registerPayment(admin, current, 200);
    await r.createInvoice(admin, orderId, null, await daysAgo(40), await daysAgo(10));

    // Seller order of 300 still to invoice; one rejected quote for the conversion rate.
    await r.newOrder(seller, [service(3, 100)]);
    const rejected = await r.saveQuote(admin, { customer_name: "Beta" }, [service(1, 10)]);
    await r.setQuoteStatus(admin, rejected, "SENT");
    await r.setQuoteStatus(admin, rejected, "REJECTED");
  });
  afterAll(async () => {
    await t.close();
  });

  it("returns every KPI computed from the fixtures for an admin", async () => {
    const data = await report(admin);
    expect(data.kpis).toEqual({
      invoiced_this_month: 500,
      open_quotes_count: 2,
      open_quotes_value: 321,
      orders_to_invoice_count: 1,
      orders_to_invoice_value: 300,
      receivable_count: 2,
      receivable_value: 800,
      overdue_count: 1,
      overdue_value: 500,
      average_ticket: 500,
      conversion_rate: 66.67,
      pipeline_value: 750,
    });
    expect(data.monthly).toHaveLength(12);
    expect(data.monthly.at(-1)!.invoiced).toBe(500);
    expect(data.monthly.reduce((sum, m) => sum + m.invoiced, 0)).toBe(1000);
    expect(data.by_salesperson).toEqual([{ id: admin, name: "Ada Admin", invoiced: 1000 }]);
    expect(data.by_customer).toEqual([{ contact_id: null, company_id: null, name: "Acme", invoiced: 1000 }]);
    expect(data.top_products).toEqual([{ product_id: null, description: "Servicio", quantity: 2, revenue: 1000 }]);
    expect(data.collected_vs_pending).toEqual({ collected: 200, pending: 800 });
  });

  it("limits a seller without invoice permission to their own quote and order figures", async () => {
    const data = await report(seller);
    expect(data.kpis).toMatchObject({
      invoiced_this_month: 0,
      open_quotes_count: 1,
      open_quotes_value: 121,
      orders_to_invoice_count: 1,
      orders_to_invoice_value: 300,
      receivable_count: 0,
      overdue_count: 0,
      conversion_rate: 100,
      pipeline_value: 0,
    });
    expect(data.by_salesperson).toEqual([]);
    expect(data.collected_vs_pending).toEqual({ collected: 0, pending: 0 });
  });
});
