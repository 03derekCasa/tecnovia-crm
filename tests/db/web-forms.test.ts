import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./harness";

const DOCUMENT = { schemaVersion: 1, meta: {}, sections: [] };

describe("web forms migration 0021: requests.source_ref", () => {
  let t: TestDb;
  let editor: string;
  let pageId: string;

  const asRole = <T>(role: "service_role" | "anon", fn: (tx: Transaction) => Promise<T>) =>
    t.db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role}`);
      await tx.query("select set_config('request.jwt.claim.role', $1, true)", [role]);
      return fn(tx);
    });

  const createPage = (slug: string) =>
    t.as(editor, (tx) =>
      tx
        .query<{ id: string }>(
          "select public.create_web_page('Interna', 'Pública', 'Captar leads', 'Verano', $1, 'services', 'corporate_blue', $2) as id",
          [slug, JSON.stringify(DOCUMENT)],
        )
        .then((r) => r.rows[0]!.id),
    );

  const insertRequest = (source: string, sourceRef: string | null) =>
    t.db
      .query<{ id: string }>(
        `insert into public.requests (lead_first_name, lead_email, subject, message, source, source_ref)
         values ('Ana', 'ana@test.dev', 'Landing: X', 'Hola', $1, $2) returning id`,
        [source, sourceRef],
      )
      .then((r) => r.rows[0]!.id);

  beforeAll(async () => {
    t = await createTestDb();
    editor = await t.createUser({ email: "web@test.dev", flags: { can_manage_web: true } });
    pageId = await createPage("pagina-formulario");
  });
  afterAll(async () => {
    await t.close();
  });

  it("accepts a landing request that references a page", async () => {
    const id = await insertRequest("landing", pageId);
    const row = (await t.db.query<{ source_ref: string }>("select source_ref from public.requests where id = $1", [id])).rows[0]!;
    expect(row.source_ref).toBe(pageId);
  });

  it("rejects source_ref on a non-landing request", async () => {
    await expect(insertRequest("public_form", pageId)).rejects.toThrow(/requests_source_ref_landing_check/);
  });

  it("sets source_ref to null when the page is deleted", async () => {
    const otherPage = await createPage("pagina-temporal");
    const id = await insertRequest("landing", otherPage);
    await t.db.query("delete from public.web_pages where id = $1", [otherPage]);
    const row = (await t.db.query<{ source_ref: string | null }>("select source_ref from public.requests where id = $1", [id])).rows[0]!;
    expect(row.source_ref).toBeNull();
  });

  it("keeps submissions and requests out of reach of anon", async () => {
    const requestId = await insertRequest("landing", pageId);
    await expect(
      asRole("anon", (tx) =>
        tx.query("insert into public.web_form_submissions (page_id, request_id, template, palette) values ($1, $2, 'services', 'corporate_blue')", [
          pageId,
          requestId,
        ]),
      ),
    ).rejects.toThrow(/permission denied/i);
    // requests keeps its table grant (0001); anon has no RLS policy, so it sees no rows.
    expect((await asRole("anon", (tx) => tx.query("select id from public.requests"))).rows).toEqual([]);
  });

  it("lets the service role record a submission", async () => {
    const requestId = await insertRequest("landing", pageId);
    const inserted = await asRole("service_role", (tx) =>
      tx.query("insert into public.web_form_submissions (page_id, request_id, template, palette) values ($1, $2, 'services', 'corporate_blue') returning id", [
        pageId,
        requestId,
      ]),
    );
    expect(inserted.rows).toHaveLength(1);
  });
});
