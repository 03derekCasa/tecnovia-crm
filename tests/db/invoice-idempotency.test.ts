import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, withRollback, type TestDb } from "./harness";
import { rpcs, service } from "./sales-rpcs";

const MIGRATION = path.resolve(__dirname, "../../supabase/migrations/0009_invoice_idempotency.sql");

describe("migration 0009: idempotent create_invoice_from_order", () => {
  let t: TestDb;
  let admin: string;
  const r = rpcs(() => t);

  const count = async (sql: string, params: unknown[] = []) =>
    Number((await t.db.query<{ n: string }>(`select count(*)::text as n from ${sql}`, params)).rows[0]!.n);
  const firstLine = async (orderId: string) =>
    (await t.db.query<{ id: string }>("select id from public.sales_order_lines where order_id = $1", [orderId])).rows[0]!.id;

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
  });
  afterAll(async () => {
    await t.close();
  });

  it("returns the same invoice for a repeated request_id on a partial invoice", async () => {
    const requestId = "33333333-3333-4333-8333-333333333333";
    const { orderId } = await r.newOrder(admin, [service(2, 100)]);
    const lines = [{ order_line_id: await firstLine(orderId), quantity: 1 }];

    const first = await r.createInvoice(admin, orderId, lines, null, null, requestId);
    const second = await r.createInvoice(admin, orderId, lines, null, null, requestId);

    expect(second).toBe(first);
    expect(await count("public.invoices where order_id = $1", [orderId])).toBe(1);
    const { rows } = await t.db.query<{ quantity_invoiced: string; request_id: string }>(
      "select l.quantity_invoiced, i.request_id from public.sales_order_lines l, public.invoices i where l.order_id = $1 and i.id = $2",
      [orderId, first],
    );
    expect(rows[0]).toEqual({ quantity_invoiced: "1.000", request_id: requestId });
  });

  it("returns the invoice that fully invoiced the order when it is retried", async () => {
    const requestId = "44444444-4444-4444-8444-444444444444";
    const { orderId } = await r.newOrder(admin, [service(1, 100)]);
    const first = await r.createInvoice(admin, orderId, null, null, null, requestId);
    expect(await r.createInvoice(admin, orderId, null, null, null, requestId)).toBe(first);
    await expect(r.createInvoice(admin, orderId)).rejects.toThrow("El pedido ya está totalmente facturado");
  });

  it("rejects a request_id already used on another order", async () => {
    const requestId = "55555555-5555-4555-8555-555555555555";
    const { orderId } = await r.newOrder(admin, [service(1, 100)]);
    const { orderId: otherOrder } = await r.newOrder(admin, [service(1, 100)]);
    await r.createInvoice(admin, orderId, null, null, null, requestId);
    await expect(r.createInvoice(admin, otherOrder, null, null, null, requestId)).rejects.toThrow(
      "La solicitud ya se usó para otro documento",
    );
    expect(await count("public.invoices where order_id = $1", [otherOrder])).toBe(0);
  });

  it("keeps creating a new invoice per call without a request_id", async () => {
    const { orderId } = await r.newOrder(admin, [service(2, 100)]);
    const lines = [{ order_line_id: await firstLine(orderId), quantity: 1 }];
    const first = await r.createInvoice(admin, orderId, lines);
    expect(await r.createInvoice(admin, orderId, lines)).not.toBe(first);
  });

  it("is idempotent when applied again", async () => {
    await withRollback(t.db, async () => {
      await t.db.exec(fs.readFileSync(MIGRATION, "utf8"));
    });
  });

  it("leaves a single create_invoice_from_order overload closed to anon", async () => {
    const { rows } = await t.db.query<{ args: string; anon: boolean; authenticated: boolean }>(
      `select pg_get_function_identity_arguments(p.oid) as args,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as authenticated
         from pg_proc p where p.proname = 'create_invoice_from_order'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.args).toContain("p_request_id uuid");
    expect(rows[0]).toMatchObject({ anon: false, authenticated: true });
  });

  it("0009 applies inside a rolled-back transaction on a 0008 database", async () => {
    const base = await createTestDb({ through: "0008" });
    const column = async () =>
      (
        await base.db.query<{ n: string }>(
          "select count(*)::text as n from information_schema.columns where table_name = 'invoices' and column_name = 'request_id'",
        )
      ).rows[0]!.n;
    try {
      await withRollback(base.db, async () => {
        await base.db.exec(fs.readFileSync(MIGRATION, "utf8"));
        expect(await column()).toBe("1");
      });
      expect(await column()).toBe("0");
    } finally {
      await base.close();
    }
  });
});
