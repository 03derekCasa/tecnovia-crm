import fs from "node:fs";
import path from "node:path";
import type { Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, withRollback, type TestDb } from "./harness";

const MIGRATION = path.resolve(__dirname, "../../supabase/migrations/0016_web_pages.sql");
const WEB_TABLES = [
  "public.web_pages",
  "public.web_page_revisions",
  "public.web_media",
  "public.web_page_events",
  "public.web_form_submissions",
];
const DOCUMENT = { schemaVersion: 1, meta: {}, sections: [] };

type PageInput = { slug: string; template?: string; palette?: string };

const createPage = (tx: Transaction, { slug, template = "services", palette = "corporate_blue" }: PageInput) =>
  tx
    .query<{ id: string }>(
      "select public.create_web_page($1, $2, $3, $4, $5, $6, $7, $8) as id",
      ["Landing interna", "Landing pública", "Captar leads", "Verano", slug, template, palette, JSON.stringify(DOCUMENT)],
    )
    .then((r) => r.rows[0]!.id);

describe("web pages migration 0016: flag, tables, RLS, create RPC", () => {
  let t: TestDb;
  let admin: string;
  let editor: string;
  let employee: string;

  const create = (userId: string, input: PageInput) => t.as(userId, (tx) => createPage(tx, input));

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    editor = await t.createUser({ email: "web@test.dev", flags: { can_manage_web: true } });
    employee = await t.createUser({ email: "employee@test.dev" });
  });
  afterAll(async () => {
    await t.close();
  });

  it("lets web editors and admins create a draft and denies plain employees", async () => {
    await expect(create(employee, { slug: "pagina-empleado" })).rejects.toThrow(/permiso/i);

    const id = await create(editor, { slug: "pagina-editor" });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await create(admin, { slug: "pagina-admin" })).toMatch(/^[0-9a-f-]{36}$/);

    const page = (
      await t.db.query<{ status: string; draft_version: number; created_by: string; draft_document: unknown }>(
        "select status, draft_version, created_by, draft_document from public.web_pages where id = $1",
        [id],
      )
    ).rows[0]!;
    expect(page).toEqual({ status: "draft", draft_version: 1, created_by: editor, draft_document: DOCUMENT });

    const revisions = (
      await t.db.query<{ kind: string; template: string; palette: string; created_by: string }>(
        "select kind, template, palette, created_by from public.web_page_revisions where page_id = $1",
        [id],
      )
    ).rows;
    expect(revisions).toEqual([{ kind: "saved", template: "services", palette: "corporate_blue", created_by: editor }]);
  });

  it("rejects invalid slugs", async () => {
    for (const slug of ["Hola", "a b", "-x", "x-", "ñandu", "preview", "admin", "ab", "a".repeat(61)]) {
      await expect(create(editor, { slug }), slug).rejects.toThrow(/web_pages_slug_check/);
    }
    expect(await create(editor, { slug: "campana-verano-2026" })).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("rejects names and texts beyond the form limits", async () => {
    const insert = (tx: Transaction, overrides: { internal?: string; public?: string; objective?: string; campaign?: string }) =>
      tx.query("select public.create_web_page($1, $2, $3, $4, $5, 'services', 'corporate_blue', $6)", [
        overrides.internal ?? "Landing interna",
        overrides.public ?? "Landing pública",
        overrides.objective ?? "",
        overrides.campaign ?? "",
        "limites",
        JSON.stringify(DOCUMENT),
      ]);
    for (const [overrides, constraint] of [
      [{ public: "a".repeat(81) }, /web_pages_public_name_check/],
      [{ public: "  ab  " }, /web_pages_public_name_check/],
      [{ internal: "a".repeat(81) }, /web_pages_internal_name_check/],
      [{ objective: "a".repeat(301) }, /web_pages_objective_check/],
      [{ campaign: "a".repeat(81) }, /web_pages_campaign_check/],
    ] as const) {
      await expect(t.as(editor, (tx) => insert(tx, overrides)), String(constraint)).rejects.toThrow(constraint);
    }
    await expect(
      t.as(editor, (tx) => insert(tx, { public: "a".repeat(80), objective: "a".repeat(300), campaign: "a".repeat(80) })),
    ).resolves.toBeDefined();
  });

  it("rejects a duplicate slug with a Spanish message", async () => {
    await create(editor, { slug: "duplicada" });
    await expect(create(admin, { slug: "duplicada" })).rejects.toThrow(/Ya existe una landing con ese slug/);
  });

  it("rejects unknown template or palette", async () => {
    await expect(create(editor, { slug: "plantilla-mala", template: "blog" })).rejects.toThrow(/template_check/);
    await expect(create(editor, { slug: "paleta-mala", palette: "neon" })).rejects.toThrow(/palette_check/);
  });

  it("hides every web table from plain employees and anon", async () => {
    for (const table of WEB_TABLES) {
      const n = await t.as(
        employee,
        async (tx) => (await tx.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n,
      );
      expect(n, table).toBe(0);
    }
    // Only pages and revisions are granted to anon (the public landing); RLS hides every unpublished row.
    for (const table of ["public.web_pages", "public.web_page_revisions"]) {
      await withRollback(t.db, async () => {
        await t.db.exec("SET LOCAL ROLE anon");
        const { rows } = await t.db.query<{ n: number }>(`select count(*)::int as n from ${table}`);
        expect(rows[0]!.n, table).toBe(0);
      });
    }
    for (const table of ["public.web_media", "public.web_page_events", "public.web_form_submissions"]) {
      await withRollback(t.db, async () => {
        await t.db.exec("SET LOCAL ROLE anon");
        await expect(t.db.query(`select count(*) from ${table}`), table).rejects.toThrow(/permission denied/i);
      });
    }
  });

  const anonRevisionCount = async () => {
    await t.db.exec("SET LOCAL ROLE anon");
    const n = (await t.db.query<{ n: number }>("select count(*)::int as n from public.web_page_revisions")).rows[0]!.n;
    await t.db.exec("RESET ROLE");
    return n;
  };
  const savedRevision = async (slug: string) =>
    (
      await t.db.query<{ id: string; page_id: string }>(
        "select r.id, r.page_id from public.web_page_revisions r join public.web_pages p on p.id = r.page_id where p.slug = $1",
        [slug],
      )
    ).rows[0]!;

  it("lets anon read only the published revision of a published page", async () => {
    await withRollback(t.db, async () => {
      const { page_id: pageId } = await savedRevision("pagina-editor");
      const { rows } = await t.db.query<{ id: string }>(
        `insert into public.web_page_revisions (page_id, document, template, palette, kind)
         values ($1, '{}', 'services', 'corporate_blue', 'published') returning id`,
        [pageId],
      );
      await t.db.query("update public.web_pages set published_revision_id = $1 where id = $2", [rows[0]!.id, pageId]);
      expect(await anonRevisionCount()).toBe(0);
      await t.db.query("update public.web_pages set status = 'published' where id = $1", [pageId]);
      expect(await anonRevisionCount()).toBe(1);
      // Last: the failed query aborts the transaction.
      await t.db.exec("SET LOCAL ROLE anon");
      await expect(t.db.query("select draft_document, preview_token from public.web_pages")).rejects.toThrow(
        /permission denied/i,
      );
    });
  });

  it("never exposes a saved revision to anon, even if a published page points at it", async () => {
    await withRollback(t.db, async () => {
      const { id, page_id: pageId } = await savedRevision("pagina-editor");
      await t.db.query("update public.web_pages set published_revision_id = $1, status = 'published' where id = $2", [
        id,
        pageId,
      ]);
      expect(await anonRevisionCount()).toBe(0);
    });
  });

  it("lets web editors read pages but write them only through RPCs", async () => {
    const { id: revisionId } = await savedRevision("pagina-editor");
    expect(
      await t.as(editor, async (tx) => (await tx.query("select 1 from public.web_pages where slug = 'pagina-editor'")).rows),
    ).toHaveLength(1);
    for (const [sql, params] of [
      ["update public.web_pages set status = 'published' where slug = 'pagina-editor'", []],
      ["update public.web_pages set published_revision_id = $1 where slug = 'pagina-editor'", [revisionId]],
      ["update public.web_pages set public_name = 'Nuevo' where slug = 'pagina-editor'", []],
      [
        `insert into public.web_pages (internal_name, public_name, slug, template, palette, draft_document, status)
         values ('X', 'X', 'directa', 'services', 'corporate_blue', '{}', 'published')`,
        [],
      ],
    ] as const) {
      await expect(t.as(editor, (tx) => tx.query(sql, [...params])), sql).rejects.toThrow(/permission denied/i);
    }
  });

  it("keeps revisions immutable", async () => {
    for (const sql of [
      "update public.web_page_revisions set kind = 'published'",
      "delete from public.web_page_revisions",
    ]) {
      const affected = await t
        .as(editor, async (tx) => (await tx.query(sql)).affectedRows ?? 0)
        .catch((e: Error) => {
          expect(e.message).toMatch(/permission denied/i);
          return 0;
        });
      expect(affected, sql).toBe(0);
    }
    const { rows } = await t.db.query<{ n: number }>(
      "select count(*)::int as n from public.web_page_revisions where kind <> 'saved'",
    );
    expect(rows[0]!.n).toBe(0);
  });

  it("defaults event details to an empty object", async () => {
    await withRollback(t.db, async () => {
      const { rows } = await t.db.query<{ details: unknown }>(
        `insert into public.web_page_events (page_id, action)
         select id, 'archive' from public.web_pages where slug = 'pagina-editor' returning details`,
      );
      expect(rows[0]!.details).toEqual({});
    });
  });

  it("only lets events and submissions reference a revision of their own page", async () => {
    const own = await savedRevision("pagina-editor");
    const other = await savedRevision("pagina-admin");
    const insertEvent = (revisionId: string) =>
      t.db.query("insert into public.web_page_events (page_id, action, revision_id) values ($1, 'publish', $2)", [
        own.page_id,
        revisionId,
      ]);
    const insertSubmission = async (revisionId: string) => {
      const { rows } = await t.db.query<{ id: string }>(
        `with c as (insert into public.contacts (first_name, email, normalized_email)
                    values ('Ana', 'ana@test.dev', 'ana@test.dev') returning id)
         insert into public.requests (contact_id, subject, message) select id, 'Landing', 'Hola' from c returning id`,
      );
      return t.db.query(
        `insert into public.web_form_submissions (page_id, revision_id, request_id, template, palette)
         values ($1, $2, $3, 'services', 'corporate_blue')`,
        [own.page_id, revisionId, rows[0]!.id],
      );
    };
    for (const [insert, constraint] of [
      [insertEvent, /web_page_events_revision_id_page_id_fkey/],
      [insertSubmission, /web_form_submissions_revision_id_page_id_fkey/],
    ] as const) {
      await withRollback(t.db, async () => {
        await insert(own.id);
      });
      await withRollback(t.db, async () => {
        await expect(insert(other.id)).rejects.toThrow(constraint);
      });
    }
  });

  it("lets web editors without sales flags read the company trade name, not plain employees", async () => {
    await withRollback(t.db, async () => {
      await t.db.exec("update public.company_settings set trade_name = 'Acme Reformas'");
      const read = (userId: string) =>
        t.as(userId, async (tx) => (await tx.query<{ trade_name: string }>("select trade_name from public.company_settings")).rows);
      expect(await read(editor)).toEqual([{ trade_name: "Acme Reformas" }]);
      expect(await read(employee)).toEqual([]);
    });
  });

  it("is idempotent when the migration runs again", async () => {
    await t.db.exec(fs.readFileSync(MIGRATION, "utf8"));
    const { rows } = await t.db.query<{ n: number }>("select count(*)::int as n from public.web_pages");
    expect(rows[0]!.n).toBeGreaterThan(0);
  });
});
