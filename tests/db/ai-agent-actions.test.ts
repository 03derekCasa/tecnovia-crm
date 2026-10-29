import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Transaction } from "@electric-sql/pglite";
import { createTestDb, type TestDb } from "./harness";

type Action = {
  type: "FOLLOWUP_TASK" | "OPPORTUNITY_NOTE" | "CUSTOMER_EMAIL";
  title: string;
  reason: string;
  payload: Record<string, unknown>;
  entity_type: string;
  entity_id: string;
  url: string;
};
type Proposal = Action & {
  id: string;
  briefing_id: string;
  run_id: string;
  status: string;
  decided_by: string | null;
  decided_at: Date | null;
  result: Record<string, unknown> | null;
};

const migration = fs.readFileSync(
  path.resolve(__dirname, "../../supabase/migrations/0014_ai_agent_actions.sql"),
  "utf8",
);
const DECIDED = "Esta acción ya se ha decidido";

const task = (title: string): Action => ({
  type: "FOLLOWUP_TASK",
  title,
  reason: "Factura vencida",
  payload: { due_in_days: 3 },
  entity_type: "invoice",
  entity_id: "11111111-1111-4111-8111-111111111111",
  url: "/sales/invoices/11111111-1111-4111-8111-111111111111",
});
const note = (title: string, entity_id: string, url: string): Action => ({
  type: "OPPORTUNITY_NOTE",
  title,
  reason: "Sin actividad",
  payload: { note_text: "Llamar" },
  entity_type: "opportunity",
  entity_id,
  url,
});
const email = (title: string): Action => ({
  type: "CUSTOMER_EMAIL",
  title,
  reason: "Presupuesto sin respuesta",
  payload: { email_goal: "Recordar el presupuesto" },
  entity_type: "quote",
  entity_id: "22222222-2222-4222-8222-222222222222",
  url: "/sales/quotes/22222222-2222-4222-8222-222222222222",
});

describe("migration 0014: AI agent actions", () => {
  let t: TestDb;
  let admin: string;
  let namelessAdmin: string;
  let seller: string;
  let today: string;
  let todayLabel: string;
  let yesterday: string;

  const asRole = <T>(role: "service_role" | "anon", fn: (tx: Transaction) => Promise<T>) =>
    t.db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role}`);
      await tx.query("select set_config('request.jwt.claim.role', $1, true)", [role]);
      return fn(tx);
    });

  const briefing = (actions: Action[]) =>
    JSON.stringify({ headline: "Titular", summary: "Resumen", model: "test/model", metadata: {}, proposed_actions: actions });

  const generate = async (tx: Transaction, actions: Action[]) => {
    const runId = (await tx.query<{ id: string }>("select public.start_ai_agent_run('daily_sales') as id")).rows[0]!.id;
    await tx.query("select public.save_ai_daily_sales_briefing($1, $2::jsonb)", [runId, briefing(actions)]);
    return runId;
  };

  const proposals = async () =>
    (await t.db.query<Proposal>("select * from public.ai_action_proposals order by title, created_at")).rows;
  const proposalId = async (title: string) =>
    (
      await t.db.query<{ id: string }>(
        "select id from public.ai_action_proposals where title = $1 and status = 'PROPOSED'",
        [title],
      )
    ).rows[0]!.id;
  const propose = async (...actions: Action[]) => {
    await t.as(admin, (tx) => generate(tx, actions));
    return Promise.all(actions.map((a) => proposalId(a.title)));
  };

  const approve = (userId: string, id: string, input: unknown) =>
    t.as(userId, async (tx) =>
      (await tx.query<{ r: Record<string, string> }>("select public.approve_ai_action($1, $2::jsonb) as r", [
        id,
        JSON.stringify(input),
      ])).rows[0]!.r,
    );
  const proposal = async (id: string) =>
    (await t.db.query<Proposal>("select * from public.ai_action_proposals where id = $1", [id])).rows[0]!;

  const newOpportunity = async (withRequest: boolean, notes: string | null = null) => {
    if (!withRequest) {
      return {
        opportunityId: (
          await t.db.query<{ id: string }>(
            "insert into public.opportunities (title, notes) values ('Sin solicitud', $1) returning id",
            [notes],
          )
        ).rows[0]!.id,
        requestId: null,
      };
    }
    const contact = (
      await t.db.query<{ id: string }>(
        "insert into public.contacts (first_name, email, normalized_email) values ('C', $1, $1) returning id",
        [`c${Math.random()}@test.dev`],
      )
    ).rows[0]!.id;
    const requestId = (
      await t.db.query<{ id: string }>(
        "insert into public.requests (contact_id, subject, message) values ($1, 'Asunto', 'Hola') returning id",
        [contact],
      )
    ).rows[0]!.id;
    const opportunityId = (
      await t.db.query<{ id: string }>("update public.opportunities set notes = $2 where request_id = $1 returning id", [
        requestId,
        notes,
      ])
    ).rows[0]!.id;
    return { opportunityId, requestId };
  };
  const opportunityNotes = async (id: string) =>
    (await t.db.query<{ notes: string | null }>("select notes from public.opportunities where id = $1", [id])).rows[0]!
      .notes;

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    await t.db.query("update public.profiles set first_name = 'Ana', last_name = 'Admin' where id = $1", [admin]);
    namelessAdmin = await t.createUser({ email: "nameless@test.dev", role: "ADMIN" });
    seller = await t.createUser({ email: "seller@test.dev", flags: { sales_enabled: true } });
    const { rows } = await t.db.query<{ today: string; label: string; yesterday: string }>(
      `select public.sales_today()::text as today, to_char(public.sales_today(), 'DD/MM/YYYY') as label,
              (public.sales_today() - 1)::text as yesterday`,
    );
    ({ today, label: todayLabel, yesterday } = rows[0]!);
  });
  beforeEach(async () => {
    await t.db.exec(`
      delete from public.sales_tasks;
      delete from public.ai_action_proposals;
      delete from public.ai_daily_sales_briefings;
    `);
  });
  afterAll(async () => {
    await t.close();
  });

  it("saves proposals with the briefing", async () => {
    const actions = [task("A tarea"), email("B correo")];
    const runId = await t.as(admin, (tx) => generate(tx, actions));
    const briefingId = (await t.db.query<{ id: string }>("select id from public.ai_daily_sales_briefings")).rows[0]!.id;
    const rows = await proposals();
    expect(rows).toHaveLength(2);
    rows.forEach((row, i) => {
      expect(row).toMatchObject({ ...actions[i], briefing_id: briefingId, run_id: runId, status: "PROPOSED", result: null });
    });
  });

  it("supersede keeps executed", async () => {
    const [executed] = await propose(task("A ejecutada"), task("B pendiente"));
    await approve(admin, executed!, { title: "Hecha", due_date: today });

    await t.as(admin, (tx) => generate(tx, [task("C nueva")]));
    expect((await proposals()).map((p) => [p.title, p.status])).toEqual([
      ["A ejecutada", "EXECUTED"],
      ["B pendiente", "SUPERSEDED"],
      ["C nueva", "PROPOSED"],
    ]);
  });

  it("a new briefing supersedes the pending proposals of earlier days and keeps executed ones", async () => {
    const [executed] = await propose(task("A ejecutada ayer"), task("B pendiente de ayer"));
    await approve(admin, executed!, { title: "Hecha", due_date: today });
    await t.db.query("update public.ai_daily_sales_briefings set briefing_date = $1", [yesterday]);

    await t.as(admin, (tx) => generate(tx, [task("C de hoy")]));
    expect((await t.db.query("select count(*)::int as n from public.ai_daily_sales_briefings")).rows[0]).toEqual({ n: 2 });
    expect((await proposals()).map((p) => [p.title, p.status])).toEqual([
      ["A ejecutada ayer", "EXECUTED"],
      ["B pendiente de ayer", "SUPERSEDED"],
      ["C de hoy", "PROPOSED"],
    ]);
  });

  it("only stores proposals with an in-app url", async () => {
    const at = (title: string, url: string): Action => ({ ...task(title), url });
    await t.as(admin, (tx) =>
      generate(tx, [at("A interna", "/sales/invoices/x"), at("B host", "//evil.example"), at("C barra", "/\\evil.example"), at("D externa", "https://evil.example")]),
    );
    expect((await proposals()).map((p) => p.title)).toEqual(["A interna"]);
  });

  it("service role saves proposals", async () => {
    await asRole("service_role", (tx) => generate(tx, [task("Servicio")]));
    expect((await proposals()).map((p) => [p.title, p.status])).toEqual([["Servicio", "PROPOSED"]]);
  });

  it("approve task creates an open task", async () => {
    const [id] = await propose(task("Seguir factura"));
    const result = await approve(admin, id!, { title: "Llamar a Acme", notes: "Antes del viernes", due_date: today });

    const tasks = (await t.db.query("select * from public.sales_tasks")).rows;
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      id: result.task_id,
      title: "Llamar a Acme",
      notes: "Antes del viernes",
      status: "OPEN",
      source: "AI",
      entity_type: "invoice",
      entity_id: task("x").entity_id,
      url: task("x").url,
      proposal_id: id,
      created_by: admin,
      completed_at: null,
    });
    const p = await proposal(id!);
    expect(p).toMatchObject({ status: "EXECUTED", decided_by: admin, result: { task_id: result.task_id } });
    expect(p.decided_at).toBeInstanceOf(Date);
  });

  it("due date in the past is rejected", async () => {
    const [id] = await propose(task("Pasada"));
    await expect(approve(admin, id!, { title: "Tarea", due_date: yesterday })).rejects.toThrow(
      "La fecha de la tarea no puede ser anterior a hoy",
    );
    await expect(approve(admin, id!, { title: "x".repeat(141), due_date: today })).rejects.toThrow(
      "El título debe tener entre 1 y 140 caracteres",
    );
    await expect(approve(admin, id!, { title: "Tarea", notes: "x".repeat(1001), due_date: today })).rejects.toThrow(
      "Las notas no pueden superar 1000 caracteres",
    );
    expect((await proposal(id!)).status).toBe("PROPOSED");
    expect((await t.db.query("select * from public.sales_tasks")).rows).toEqual([]);
  });

  it("approve note appends a dated line", async () => {
    const { opportunityId } = await newOpportunity(false, "Nota previa");
    const [id] = await propose(note("Nota", opportunityId, "/opportunities"));
    const result = await approve(admin, id!, { note_text: "Cliente interesado" });

    expect(result).toEqual({ opportunity_id: opportunityId });
    expect(await opportunityNotes(opportunityId)).toBe(`Nota previa\n[${todayLabel} · Ana Admin] Cliente interesado`);
    expect(await proposal(id!)).toMatchObject({ status: "EXECUTED", decided_by: admin });
  });

  it("approve note resolves both opportunity ref shapes", async () => {
    // opportunity:<id> of an opportunity with a request: entity_id is the opportunity, url is its request page.
    const linked = await newOpportunity(true);
    // opportunity-request:<request id>: entity_id is the request.
    const byRequest = await newOpportunity(true, "Previa");
    const [first, second] = await propose(
      note("A id", linked.opportunityId, `/requests/${linked.requestId}`),
      note("B solicitud", byRequest.requestId!, `/requests/${byRequest.requestId}`),
    );

    expect(await approve(namelessAdmin, first!, { note_text: "Uno" })).toEqual({ opportunity_id: linked.opportunityId });
    expect(await approve(namelessAdmin, second!, { note_text: "Dos" })).toEqual({
      opportunity_id: byRequest.opportunityId,
    });
    // Empty notes get the line alone; the display name falls back to the email.
    expect(await opportunityNotes(linked.opportunityId)).toBe(`[${todayLabel} · nameless@test.dev] Uno`);
    expect(await opportunityNotes(byRequest.opportunityId)).toBe(`Previa\n[${todayLabel} · nameless@test.dev] Dos`);
  });

  it("a note by an admin without a name or email is signed as Administrador", async () => {
    const blank = await t.createUser({ email: "blank@test.dev", role: "ADMIN" });
    await t.db.query("update public.profiles set first_name = null, last_name = null, email = '' where id = $1", [blank]);
    const { opportunityId } = await newOpportunity(false);
    const [id] = await propose(note("Sin autor", opportunityId, "/opportunities"));

    await approve(blank, id!, { note_text: "Texto" });
    expect(await opportunityNotes(opportunityId)).toBe(`[${todayLabel} · Administrador] Texto`);
  });

  it("missing opportunity", async () => {
    const { opportunityId } = await newOpportunity(false);
    const [id] = await propose(note("Borrada", opportunityId, "/opportunities"));
    await t.db.query("delete from public.opportunities where id = $1", [opportunityId]);

    await expect(approve(admin, id!, { note_text: "Texto" })).rejects.toThrow("La oportunidad ya no existe");
    await expect(approve(admin, id!, { note_text: "" })).rejects.toThrow("La nota debe tener entre 1 y 1000 caracteres");
    expect((await proposal(id!)).status).toBe("PROPOSED");
  });

  it("approve email stores subject and body", async () => {
    const [id] = await propose(email("Correo"));
    const result = await approve(admin, id!, { subject: "Su presupuesto", body: "Hola,\nle escribimos..." });

    expect(result).toEqual({ subject: "Su presupuesto", body: "Hola,\nle escribimos..." });
    expect(await proposal(id!)).toMatchObject({ status: "EXECUTED", decided_by: admin, result });
  });

  it("email approval validates subject and body", async () => {
    const [id] = await propose(email("Correo"));
    await expect(approve(admin, id!, { subject: "", body: "Hola" })).rejects.toThrow(
      "El asunto debe tener entre 1 y 200 caracteres",
    );
    await expect(approve(admin, id!, { subject: "Asunto", body: "x".repeat(5001) })).rejects.toThrow(
      "El cuerpo debe tener entre 1 y 5000 caracteres",
    );
  });

  it("double approve is rejected", async () => {
    const [id] = await propose(email("Correo"));
    await approve(admin, id!, { subject: "Asunto", body: "Cuerpo" });
    await expect(approve(admin, id!, { subject: "Otro", body: "Otro" })).rejects.toThrow(DECIDED);
    await expect(
      t.as(admin, (tx) => tx.query("select public.dismiss_ai_action($1, null)", [id])),
    ).rejects.toThrow(DECIDED);
    expect((await proposal(id!)).result).toEqual({ subject: "Asunto", body: "Cuerpo" });
  });

  it("dismiss stores the reason", async () => {
    const [withReason, withoutReason] = await propose(task("A con motivo"), task("B sin motivo"));
    await t.as(admin, (tx) => tx.query("select public.dismiss_ai_action($1, $2)", [withReason, "No aplica"]));
    await t.as(admin, (tx) => tx.query("select public.dismiss_ai_action($1, null)", [withoutReason]));

    expect(await proposal(withReason!)).toMatchObject({ status: "DISMISSED", decided_by: admin, result: { reason: "No aplica" } });
    expect(await proposal(withoutReason!)).toMatchObject({ status: "DISMISSED", result: { reason: null } });
    await expect(approve(admin, withReason!, { title: "Tarea", due_date: today })).rejects.toThrow(DECIDED);
  });

  it("dismiss reason is capped at 400 characters", async () => {
    const [id] = await propose(task("Motivo largo"));
    const dismiss = (reason: string) => t.as(admin, (tx) => tx.query("select public.dismiss_ai_action($1, $2)", [id, reason]));
    await expect(dismiss("x".repeat(401))).rejects.toThrow("El motivo no puede superar 400 caracteres");
    expect((await proposal(id!)).status).toBe("PROPOSED");
    await dismiss(`  ${"x".repeat(400)}  `);
    expect((await proposal(id!)).status).toBe("DISMISSED");
  });

  it("complete task", async () => {
    const [id] = await propose(task("Completar"));
    const { task_id } = await approve(admin, id!, { title: "Tarea", due_date: today });
    await t.as(admin, (tx) => tx.query("select public.complete_sales_task($1)", [task_id]));
    const done = (await t.db.query("select status, completed_at, completed_by from public.sales_tasks")).rows[0] as {
      status: string;
      completed_at: Date;
      completed_by: string;
    };
    expect(done).toMatchObject({ status: "DONE", completed_by: admin });

    // Already done: no-op, keeps the first completion.
    await t.as(namelessAdmin, (tx) => tx.query("select public.complete_sales_task($1)", [task_id]));
    expect((await t.db.query("select status, completed_at, completed_by from public.sales_tasks")).rows[0]).toEqual(done);
  });

  it("employee and anon cannot read or call", async () => {
    const [id] = await propose(task("A tarea"));
    const { task_id } = await approve(admin, id!, { title: "Tarea", due_date: today });
    const [other] = await propose(email("B correo"));

    for (const table of ["ai_action_proposals", "sales_tasks"]) {
      expect((await t.as(seller, (tx) => tx.query(`select * from public.${table}`))).rows).toEqual([]);
      expect((await t.as(admin, (tx) => tx.query(`select * from public.${table}`))).rows.length).toBeGreaterThan(0);
      await expect(asRole("anon", (tx) => tx.query(`select * from public.${table}`))).rejects.toThrow(
        /permission denied/i,
      );
    }

    const calls: [string, unknown[]][] = [
      ["select public.approve_ai_action($1, '{}'::jsonb)", [other]],
      ["select public.dismiss_ai_action($1, null)", [other]],
      ["select public.save_ai_action_draft($1, '{}'::jsonb)", [other]],
      ["select public.complete_sales_task($1)", [task_id]],
    ];
    for (const [sql, params] of calls) {
      await expect(t.as(seller, (tx) => tx.query(sql, params))).rejects.toThrow(
        "Solo un administrador puede gestionar las acciones",
      );
      await expect(asRole("anon", (tx) => tx.query(sql, params))).rejects.toThrow(/permission denied/i);
    }
    expect((await proposal(other!)).status).toBe("PROPOSED");
  });

  it("save draft only on proposed emails", async () => {
    const [mail, followup] = await propose(email("A correo"), task("B tarea"));
    const draft = { subject: "Asunto", body: "Cuerpo" };
    const save = (id: string, value: unknown) =>
      t.as(admin, (tx) => tx.query("select public.save_ai_action_draft($1, $2::jsonb)", [id, JSON.stringify(value)]));

    await save(mail!, draft);
    expect((await proposal(mail!)).payload).toEqual({ email_goal: "Recordar el presupuesto", draft });

    await expect(save(followup!, draft)).rejects.toThrow("Solo los correos admiten borrador");
    await expect(save(mail!, { subject: "x".repeat(201), body: "Cuerpo" })).rejects.toThrow(
      "El asunto debe tener entre 1 y 200 caracteres",
    );
    await approve(admin, mail!, draft);
    await expect(save(mail!, draft)).rejects.toThrow(DECIDED);
    await expect(save("33333333-3333-4333-8333-333333333333", draft)).rejects.toThrow("La acción no existe");
  });

  it("customer_email agent runs can start", async () => {
    const ids = await t.as(admin, async (tx) => {
      const daily = (await tx.query<{ id: string }>("select public.start_ai_agent_run('daily_sales') as id")).rows[0]!.id;
      const mail = (await tx.query<{ id: string }>("select public.start_ai_agent_run('customer_email') as id")).rows[0]!.id;
      await tx.query("select public.finish_ai_agent_run($1, 'SUCCEEDED', 'm', 1, 2, null, '{}'::jsonb)", [mail]);
      await tx.query("select public.finish_ai_agent_run($1, 'FAILED', null, null, null, 'x', '{}'::jsonb)", [daily]);
      return { mail };
    });
    expect((await t.db.query("select agent_name, status from public.ai_agent_runs where id = $1", [ids.mail])).rows).toEqual([
      { agent_name: "customer_email", status: "SUCCEEDED" },
    ]);
  });

  it("re-running the migration keeps the data", async () => {
    await propose(task("Persistente"));
    await t.db.exec(migration);
    expect((await proposals()).map((p) => p.title)).toEqual(["Persistente"]);
  });
});
