import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./harness";

describe("migration 0011: AI daily sales agent", () => {
  let t: TestDb;
  let admin: string;
  let employee: string;

  const start = (user = admin) =>
    t.as(user, async (tx) => (await tx.query<{ id: string }>("select public.start_ai_agent_run('daily_sales') as id")).rows[0]!.id);
  const save = (runId: string, headline: string, extra: Record<string, unknown> = {}) =>
    t.as(admin, async (tx) =>
      (
        await tx.query<{ d: string }>("select public.save_ai_daily_sales_briefing($1, $2::jsonb)::text as d", [
          runId,
          JSON.stringify({
            headline,
            summary: "Resumen",
            metrics: { open: 1 },
            priorities: [],
            opportunities: [],
            wins: [],
            risks: [],
            raw_context: { a: 1 },
            model: "test/model",
            input_tokens: 120,
            output_tokens: 45,
            metadata: { attempts: 1 },
            ...extra,
          }),
        ])
      ).rows[0]!.d,
    );
  const finish = (runId: string, status: string, error: string | null) =>
    t.as(admin, (tx) =>
      tx.query("select public.finish_ai_agent_run($1, $2, 'test/model', 10, 5, $3, '{}'::jsonb)", [runId, status, error]),
    );
  const run = async (id: string) =>
    (await t.db.query<Record<string, unknown>>("select * from public.ai_agent_runs where id = $1", [id])).rows[0]!;
  const briefings = async () =>
    (await t.db.query<Record<string, unknown>>("select * from public.ai_daily_sales_briefings order by briefing_date")).rows;

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    employee = await t.createUser({ email: "emp@test.dev", flags: { sales_enabled: true } });
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.db.exec("delete from public.ai_daily_sales_briefings; delete from public.ai_agent_runs;");
  });

  it("admin starts, saves and the run is SUCCEEDED", async () => {
    const runId = await start();
    const date = await save(runId, "Titular");

    const rows = await briefings();
    expect(rows).toHaveLength(1);
    const today = (await t.db.query<{ d: string }>("select public.sales_today()::text as d")).rows[0]!.d;
    expect(date).toBe(today);
    expect(rows[0]).toMatchObject({ headline: "Titular", run_id: runId, generated_by: admin, user_id: null, model: "test/model" });
    expect(await run(runId)).toMatchObject({
      status: "SUCCEEDED",
      model: "test/model",
      input_tokens: 120,
      output_tokens: 45,
      metadata: { attempts: 1 },
      triggered_by: admin,
    });
    expect((await run(runId)).finished_at).not.toBeNull();
    expect((await run(runId)).duration_ms).not.toBeNull();
  });

  it("concurrent start is rejected", async () => {
    await start();
    await expect(start()).rejects.toThrow("Ya se está generando un briefing");
  });

  it("stale run is recovered", async () => {
    const first = await start();
    await t.db.query("update public.ai_agent_runs set started_at = now() - interval '6 minutes' where id = $1", [first]);
    const second = await start();
    expect(second).not.toBe(first);
    expect(await run(first)).toMatchObject({ status: "FAILED", error: "STALE" });
    expect((await run(first)).finished_at).not.toBeNull();
    expect((await run(second)).status).toBe("RUNNING");
  });

  it("regenerating the same day replaces the row", async () => {
    await save(await start(), "Primero");
    await save(await start(), "Segundo");
    const rows = await briefings();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.headline).toBe("Segundo");
  });

  it("earlier days are untouched", async () => {
    await t.db.query(
      `insert into public.ai_daily_sales_briefings (briefing_date, headline, summary, generated_at)
       values (public.sales_today() - 1, 'Ayer', 'Resumen', now())`,
    );
    await save(await start(), "Hoy");
    const rows = await briefings();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.headline)).toEqual(["Ayer", "Hoy"]);
  });

  it("failed run leaves the briefing intact", async () => {
    await save(await start(), "Titular");
    const failed = await start();
    await finish(failed, "FAILED", "INVALID_JSON");

    expect(await briefings()).toMatchObject([{ headline: "Titular" }]);
    expect(await run(failed)).toMatchObject({ status: "FAILED", error: "INVALID_JSON", input_tokens: 10 });
    await expect(finish(failed, "FAILED", "again")).rejects.toThrow();
    await expect(save(failed, "Tarde")).rejects.toThrow();
  });

  it("employee cannot read or call", async () => {
    const runId = await start();
    await save(runId, "Titular");
    const open = await start();

    for (const table of ["ai_agent_runs", "ai_daily_sales_briefings"]) {
      const { rows } = await t.as(employee, (tx) => tx.query(`select * from public.${table}`));
      expect(rows).toHaveLength(0);
    }
    const msg = "Solo un administrador puede generar el briefing";
    await expect(start(employee)).rejects.toThrow(msg);
    await expect(
      t.as(employee, (tx) => tx.query("select public.finish_ai_agent_run($1, 'FAILED', null, null, null, 'x', '{}'::jsonb)", [open])),
    ).rejects.toThrow(msg);
    await expect(
      t.as(employee, (tx) => tx.query("select public.save_ai_daily_sales_briefing($1, '{}'::jsonb)", [open])),
    ).rejects.toThrow(msg);
  });
});
