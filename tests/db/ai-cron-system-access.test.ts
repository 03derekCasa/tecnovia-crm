import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Transaction } from "@electric-sql/pglite";
import { createTestDb, type TestDb } from "./harness";
import { rpcs, service } from "./sales-rpcs";

const briefing = JSON.stringify({ headline: "Titular", summary: "Resumen", model: "test/model", metadata: {} });

/** Same fixtures in any database: a seller's invoice plus an admin's partially paid invoice. */
async function seed(t: TestDb) {
  const r = rpcs(() => t);
  const admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
  const seller = await t.createUser({ email: "seller@test.dev", flags: { sales_enabled: true, can_manage_invoices: true } });
  await r.saveQuote(admin, { customer_name: "Acme" }, [service(1, 200)]);
  const sellerOrder = await r.newOrder(seller, [service(1, 300)]);
  await r.createInvoice(seller, sellerOrder.orderId);
  const adminOrder = await r.newOrder(admin, [service(2, 500)]);
  const invoice = await r.createInvoice(admin, adminOrder.orderId);
  await r.registerPayment(admin, invoice, 200);
  return { admin, seller };
}

describe("migration 0012: service role access to the AI agent", () => {
  let t: TestDb;
  let admin: string;
  let seller: string;

  const asRole = <T>(role: "service_role" | "anon", fn: (tx: Transaction) => Promise<T>) =>
    t.db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role}`);
      await tx.query("select set_config('request.jwt.claim.role', $1, true)", [role]);
      return fn(tx);
    });
  const asService = <T>(fn: (tx: Transaction) => Promise<T>) => asRole("service_role", fn);
  const startRun = () =>
    asService(async (tx) => (await tx.query<{ id: string }>("select public.start_ai_agent_run('daily_sales') as id")).rows[0]!.id);

  beforeAll(async () => {
    t = await createTestDb();
    ({ admin, seller } = await seed(t));
  });
  afterAll(async () => {
    await t.close();
  });

  it("service role runs sales_report and sees all invoices", async () => {
    const { rows } = await asService((tx) =>
      tx.query<{ r: { kpis: Record<string, number> } }>("select public.sales_report() as r"),
    );
    expect(rows[0]!.r.kpis).toMatchObject({ receivable_value: 1100, receivable_count: 2 });
  });

  it("service role reads invoices created by a seller directly from the table", async () => {
    const { rows } = await asService((tx) =>
      tx.query<{ created_by: string }>("select created_by from public.invoices where created_by = $1", [seller]),
    );
    expect(rows).toHaveLength(1);
  });

  it("sales_report output for an admin is unchanged by 0012", async () => {
    const before = await createTestDb({ through: "0011" });
    try {
      const old = await seed(before);
      // User ids are random per database: mask them before comparing.
      const read = (db: TestDb, ids: { admin: string; seller: string }) =>
        db.as(ids.admin, async (tx) =>
          JSON.stringify((await tx.query<{ r: unknown }>("select public.sales_report() as r")).rows[0]!.r)
            .replaceAll(ids.admin, "ADMIN")
            .replaceAll(ids.seller, "SELLER"),
        );
      expect(await read(t, { admin, seller })).toBe(await read(before, old));
    } finally {
      await before.close();
    }
  });

  it("service role starts, saves and finishes a run with null triggered_by and generated_by", async () => {
    const runId = await startRun();
    await asService((tx) => tx.query("select public.save_ai_daily_sales_briefing($1, $2::jsonb)", [runId, briefing]));
    const run = (await t.db.query("select * from public.ai_agent_runs where id = $1", [runId])).rows[0];
    expect(run).toMatchObject({ status: "SUCCEEDED", triggered_by: null });
    expect((await t.db.query("select generated_by from public.ai_daily_sales_briefings")).rows).toEqual([{ generated_by: null }]);

    const failed = await startRun();
    await asService((tx) =>
      tx.query("select public.finish_ai_agent_run($1, 'FAILED', null, null, null, 'x', '{}'::jsonb)", [failed]),
    );
    expect((await t.db.query("select status, triggered_by from public.ai_agent_runs where id = $1", [failed])).rows).toEqual([
      { status: "FAILED", triggered_by: null },
    ]);
  });

  it("anon cannot call the AI RPCs or sales_report", async () => {
    for (const sql of [
      "select public.sales_report()",
      "select public.start_ai_agent_run('daily_sales')",
      "select public.finish_ai_agent_run(gen_random_uuid(), 'FAILED', null, null, null, 'x', '{}'::jsonb)",
      "select public.save_ai_daily_sales_briefing(gen_random_uuid(), '{}'::jsonb)",
    ]) {
      await expect(asRole("anon", (tx) => tx.query(sql))).rejects.toThrow(/permission denied/i);
    }
  });

  it("employee still cannot call the AI RPCs", async () => {
    const msg = "Solo un administrador puede generar el briefing";
    await expect(t.as(seller, (tx) => tx.query("select public.start_ai_agent_run('daily_sales')"))).rejects.toThrow(msg);
    await expect(
      t.as(seller, (tx) =>
        tx.query("select public.finish_ai_agent_run(gen_random_uuid(), 'FAILED', null, null, null, 'x', '{}'::jsonb)"),
      ),
    ).rejects.toThrow(msg);
    await expect(
      t.as(seller, (tx) => tx.query("select public.save_ai_daily_sales_briefing(gen_random_uuid(), '{}'::jsonb)")),
    ).rejects.toThrow(msg);
  });
});
