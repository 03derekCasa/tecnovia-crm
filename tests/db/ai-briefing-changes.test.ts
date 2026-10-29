import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Transaction } from "@electric-sql/pglite";
import { createTestDb, type TestDb } from "./harness";

const migration = fs.readFileSync(
  path.resolve(__dirname, "../../supabase/migrations/0013_ai_briefing_changes.sql"),
  "utf8",
);
const change = (title: string) => ({ title, description: "Detalle", ref: null });
const briefing = (changes?: unknown) =>
  JSON.stringify({ headline: "Titular", summary: "Resumen", model: "test/model", metadata: {}, changes });

describe("migration 0013: briefing changes", () => {
  let t: TestDb;
  let admin: string;
  let seller: string;

  const startRun = (tx: Transaction) =>
    tx.query<{ id: string }>("select public.start_ai_agent_run('daily_sales') as id").then((r) => r.rows[0]!.id);
  const save = (runId: string, payload: string) => (tx: Transaction) =>
    tx.query("select public.save_ai_daily_sales_briefing($1, $2::jsonb)", [runId, payload]);
  const storedChanges = async () =>
    (await t.db.query<{ changes: unknown }>("select changes from public.ai_daily_sales_briefings")).rows[0]!.changes;

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    seller = await t.createUser({ email: "seller@test.dev", flags: { sales_enabled: true } });
  });
  afterAll(async () => {
    await t.close();
  });

  it("saves and replaces changes", async () => {
    const first = await t.as(admin, startRun);
    await t.as(admin, save(first, briefing([change("Uno")])));
    expect(await storedChanges()).toEqual([change("Uno")]);

    const second = await t.as(admin, startRun);
    await t.as(admin, save(second, briefing([change("Dos"), change("Tres")])));
    expect(await storedChanges()).toEqual([change("Dos"), change("Tres")]);

    const third = await t.as(admin, startRun);
    await t.as(admin, save(third, briefing()));
    expect(await storedChanges()).toEqual([]);
  });

  it("existing rows default to an empty array", async () => {
    const old = await createTestDb({ through: "0012" });
    try {
      await old.db.exec(
        "insert into public.ai_daily_sales_briefings (briefing_date, headline, summary, generated_at) values (current_date, 'h', 's', now())",
      );
      await old.db.exec(migration);
      const { rows } = await old.db.query("select changes from public.ai_daily_sales_briefings");
      expect(rows).toEqual([{ changes: [] }]);
    } finally {
      await old.close();
    }
  });

  it("service role still saves", async () => {
    await t.db.exec("delete from public.ai_daily_sales_briefings");
    await t.db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role");
      await tx.query("select set_config('request.jwt.claim.role', 'service_role', true)");
      await save(await startRun(tx), briefing([change("Servicio")]))(tx);
    });
    expect(await storedChanges()).toEqual([change("Servicio")]);
  });

  it("employee still cannot save", async () => {
    await expect(
      t.as(seller, (tx) => tx.query("select public.save_ai_daily_sales_briefing(gen_random_uuid(), '{}'::jsonb)")),
    ).rejects.toThrow("Solo un administrador puede generar el briefing");
  });
});
