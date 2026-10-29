import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./harness";

const MIGRATION_0010 = fs.readFileSync(
  path.resolve(__dirname, "../../supabase/migrations/0010_restore_request_opportunity_triggers.sql"),
  "utf8",
);

type Opp = {
  id: string;
  title: string;
  contact_id: string | null;
  company_id: string | null;
  request_id: string | null;
  stage: string;
  value: string;
  currency: string;
  probability: number;
};

describe("migration 0010: restore request -> opportunity triggers", () => {
  let t: TestDb;
  let contactA: string;
  let contactB: string;
  let companyA: string;

  const opps = async (requestId: string) =>
    (await t.db.query<Opp>("select * from public.opportunities where request_id = $1", [requestId])).rows;

  const insertRequest = async (subject: string, contactId = contactA) =>
    (
      await t.db.query<{ id: string }>(
        "insert into public.requests (contact_id, subject, message) values ($1, $2, 'hello') returning id",
        [contactId, subject],
      )
    ).rows[0]!.id;

  beforeAll(async () => {
    t = await createTestDb({ through: "0009" });
    // Simulate the live database: 0004 triggers and functions are missing.
    await t.db.exec(`
      drop trigger requests_create_opportunity on public.requests;
      drop trigger requests_sync_opportunity on public.requests;
      drop function public.create_opportunity_from_request();
      drop function public.sync_opportunity_from_request();
    `);
    const ins = (email: string) =>
      t.db.query<{ id: string }>(
        "insert into public.contacts (first_name, email, normalized_email) values ('T', $1, $1) returning id",
        [email],
      );
    contactA = (await ins("a@test.dev")).rows[0]!.id;
    contactB = (await ins("b@test.dev")).rows[0]!.id;
    companyA = (
      await t.db.query<{ id: string }>("insert into public.companies (name, normalized_name) values ('Acme', 'acme') returning id")
    ).rows[0]!.id;
  });
  afterAll(async () => {
    await t.close();
  });

  it("without 0010 a new request gets no opportunity (reproduces the bug)", async () => {
    const id = await insertRequest("before");
    expect(await opps(id)).toHaveLength(0);
  });

  let deletedReqId: string;
  let driftReqId: string;
  let driftOppId: string;

  it("seeds a deleted-opportunity request and a drifted opportunity before 0010", async () => {
    // Created by the old trigger in the past, then deleted by an admin.
    deletedReqId = await insertRequest("deleted");
    driftReqId = await insertRequest("drift", contactB);
    driftOppId = (
      await t.db.query<{ id: string }>(
        "insert into public.opportunities (title, contact_id, request_id) values ('drift', $1, $2) returning id",
        [contactA, driftReqId],
      )
    ).rows[0]!.id;
    expect(await opps(deletedReqId)).toHaveLength(0);
  });

  it("applies 0010 twice without error (idempotent)", async () => {
    await t.db.exec(MIGRATION_0010);
    await t.db.exec(MIGRATION_0010);
  });

  it("aligns an opportunity whose contact differs from its request, keeping the title", async () => {
    const { rows } = await t.db.query<Opp>("select * from public.opportunities where id = $1", [driftOppId]);
    expect(rows[0]!.contact_id).toBe(contactB);
    expect(rows[0]!.title).toBe("drift");
  });

  it("does not backfill a request whose opportunity was deleted", async () => {
    expect(await opps(deletedReqId)).toHaveLength(0);
  });

  it("creates exactly one NEW 500 EUR opportunity for a new request", async () => {
    const id = await insertRequest("fresh");
    const rows = await opps(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: "fresh",
      contact_id: contactA,
      stage: "NEW",
      currency: "EUR",
      probability: 10,
    });
    expect(Number(rows[0]!.value)).toBe(500);
  });

  it("does not duplicate the opportunity when 0010 is re-run after the request exists", async () => {
    const id = await insertRequest("dup");
    await t.db.exec(MIGRATION_0010);
    expect(await opps(id)).toHaveLength(1);
  });

  it("syncs subject, contact and company from the request to the opportunity", async () => {
    const id = await insertRequest("sync");
    await t.db.query(
      "update public.requests set subject = 'renamed', contact_id = $2, company_id = $3 where id = $1",
      [id, contactB, companyA],
    );
    const rows = await opps(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "renamed", contact_id: contactB, company_id: companyA });
  });

  it("installs the functions with a statement timeout", async () => {
    const { rows } = await t.db.query<{ proname: string; proconfig: string[] }>(
      "select proname, proconfig from pg_proc where proname in ('create_opportunity_from_request','sync_opportunity_from_request')",
    );
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r.proconfig).toContain("statement_timeout=5s");
  });
});

describe("full migration chain 0001-0010", () => {
  it("applies on a fresh database and a new request still gets one opportunity", async () => {
    const t = await createTestDb();
    try {
      const contact = (
        await t.db.query<{ id: string }>(
          "insert into public.contacts (first_name, email, normalized_email) values ('T', 'c@test.dev', 'c@test.dev') returning id",
        )
      ).rows[0]!.id;
      const req = (
        await t.db.query<{ id: string }>(
          "insert into public.requests (contact_id, subject, message) values ($1, 's', 'm') returning id",
          [contact],
        )
      ).rows[0]!.id;
      const { rows } = await t.db.query("select 1 from public.opportunities where request_id = $1", [req]);
      expect(rows).toHaveLength(1);
    } finally {
      await t.close();
    }
  });
});
