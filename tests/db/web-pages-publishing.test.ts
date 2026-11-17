import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { webDocumentSchema } from "@/lib/web/document";
import { createTestDb, withRollback, type TestDb } from "./harness";

const MIGRATION = path.resolve(__dirname, "../../supabase/migrations/0018_web_pages_publishing.sql");
const DOCUMENT = { schemaVersion: 1, meta: {}, sections: [] };
const META = { seoTitle: "Reformas en verano", seoDescription: "Pide presupuesto", privacyUrl: "https://acme.dev/p" };
const CONFLICT = /Otra persona ha modificado esta landing\. Recarga para ver los cambios\./;
const SLUG_LOCKED = /El slug no se puede cambiar después de publicar\./;
const CANNOT_PUBLISH = /El usuario no puede publicar\./;

type Page = {
  slug: string;
  status: string;
  draft_version: number;
  draft_document: { meta: unknown };
  published_revision_id: string | null;
  previous_published_revision_id: string | null;
  preview_token: string | null;
};

describe("web pages migration 0018: settings, preview token, publish, unpublish", () => {
  let t: TestDb;
  let admin: string;
  let editor: string;
  let employee: string;
  let n = 0;

  const createPage = (slug = `landing-${++n}`) =>
    t.as(editor, async (tx) =>
      (
        await tx.query<{ id: string }>(
          "select public.create_web_page('Landing interna', 'Landing pública', null, null, $1, 'services', 'corporate_blue', $2) as id",
          [slug, JSON.stringify(DOCUMENT)],
        )
      ).rows[0]!.id,
    );
  const page = async (id: string) =>
    (await t.db.query<Page>("select * from public.web_pages where id = $1", [id])).rows[0]!;
  const events = async (id: string) =>
    (
      await t.db.query<{ action: string; revision_id: string | null; details: unknown; actor_id: string }>(
        "select action, revision_id, details, actor_id from public.web_page_events where page_id = $1 order by created_at, id",
        [id],
      )
    ).rows;

  const updateSettings = (userId: string, id: string, version: number, meta: unknown, slug: string) =>
    t.as(userId, async (tx) =>
      (
        await tx.query<{ v: number }>("select public.update_web_page_settings($1, $2, $3, $4) as v", [
          id,
          version,
          JSON.stringify(meta),
          slug,
        ])
      ).rows[0]!.v,
    );
  const previewToken = (userId: string, id: string) =>
    t.as(userId, async (tx) =>
      (await tx.query<{ token: string }>("select public.create_web_page_preview_token($1) as token", [id])).rows[0]!
        .token,
    );
  const publish = (userId: string, id: string, version = 1) =>
    t.as(userId, async (tx) =>
      (await tx.query<{ rev: string }>("select public.publish_web_page($1, $2) as rev", [id, version])).rows[0]!.rev,
    );
  const unpublish = (userId: string, id: string) =>
    t.as(userId, (tx) => tx.query("select public.unpublish_web_page($1)", [id]));

  const asAnon = async <T>(fn: () => Promise<T>) =>
    withRollback(t.db, async () => {
      await t.db.exec("SET LOCAL ROLE anon");
      return fn();
    });
  const anonPublished = (slug: string) =>
    asAnon(
      async () =>
        (
          await t.db.query<{ document: unknown; company_name: string }>(
            `select r.document, r.company_name from public.web_pages p
             join public.web_page_revisions r on r.id = p.published_revision_id
             where p.slug = $1 and p.status = 'published'`,
            [slug],
          )
        ).rows,
    );

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    editor = await t.createUser({ email: "web@test.dev", flags: { can_manage_web: true } });
    employee = await t.createUser({ email: "employee@test.dev" });
    await t.db.exec("update public.company_settings set trade_name = '  Acme Reformas  '");
  });
  afterAll(async () => {
    await t.close();
  });

  it("editor updates meta and slug before publish and gets version + 1", async () => {
    const id = await createPage("antes-de-publicar");
    expect(await updateSettings(editor, id, 1, META, "nuevo-slug")).toBe(2);

    const row = await page(id);
    expect(row.slug).toBe("nuevo-slug");
    expect(row.draft_version).toBe(2);
    expect(row.draft_document).toEqual({ ...DOCUMENT, meta: META });
    expect(await events(id)).toEqual([
      {
        action: "slug_change",
        revision_id: null,
        details: { slug: { from: "antes-de-publicar", to: "nuevo-slug" } },
        actor_id: editor,
      },
    ]);

    // Same slug: only the meta changes, no slug details.
    expect(await updateSettings(editor, id, 2, {}, "nuevo-slug")).toBe(3);
    expect((await events(id))[1]).toMatchObject({ action: "settings", details: {} });
    // A null slug keeps the current one.
    expect(
      await t.as(editor, async (tx) =>
        (
          await tx.query<{ v: number }>("select public.update_web_page_settings($1, 3, $2, null) as v", [
            id,
            JSON.stringify(META),
          ])
        ).rows[0]!.v,
      ),
    ).toBe(4);
    expect((await page(id)).slug).toBe("nuevo-slug");
    expect((await events(id))[2]).toMatchObject({ action: "settings", details: {} });
  });

  it("stale expected version raises the conflict message", async () => {
    const id = await createPage();
    await updateSettings(editor, id, 1, META, (await page(id)).slug);
    await expect(updateSettings(admin, id, 1, {}, (await page(id)).slug)).rejects.toThrow(CONFLICT);
    expect((await page(id)).draft_document.meta).toEqual(META);
  });

  it("rejects a slug already used by another landing", async () => {
    const id = await createPage();
    await createPage("ocupado");
    await expect(updateSettings(editor, id, 1, {}, "ocupado")).rejects.toThrow(/Ya existe una landing con ese slug/);
  });

  it("employee cannot update settings", async () => {
    const id = await createPage();
    await expect(updateSettings(employee, id, 1, META, "otro-slug")).rejects.toThrow(/permiso/i);
    expect((await page(id)).draft_version).toBe(1);
  });

  it("preview token is returned, stored and rotated", async () => {
    const id = await createPage();
    const first = await previewToken(editor, id);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect((await page(id)).preview_token).toBe(first);

    const second = await previewToken(admin, id);
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(second).not.toBe(first);
    expect((await page(id)).preview_token).toBe(second);
    // The audit never stores the token itself.
    expect(await events(id)).toEqual([
      { action: "preview_link", revision_id: null, details: {}, actor_id: editor },
      { action: "preview_link", revision_id: null, details: {}, actor_id: admin },
    ]);

    await expect(previewToken(employee, id)).rejects.toThrow(/permiso/i);
  });

  it("editor cannot publish", async () => {
    const id = await createPage();
    await expect(publish(editor, id)).rejects.toThrow(CANNOT_PUBLISH);
    await expect(publish(employee, id)).rejects.toThrow(CANNOT_PUBLISH);
    const row = await page(id);
    expect(row.status).toBe("draft");
    expect(row.published_revision_id).toBeNull();
  });

  it("admin publishes: published revision with company_name, pointers and status set, event logged", async () => {
    const id = await createPage();
    await updateSettings(editor, id, 1, META, (await page(id)).slug);
    await expect(publish(admin, id, 1)).rejects.toThrow(CONFLICT);

    const revisionId = await publish(admin, id, 2);
    const row = await page(id);
    expect(row.status).toBe("published");
    expect(row.published_revision_id).toBe(revisionId);
    expect(row.previous_published_revision_id).toBeNull();
    expect(row.draft_version).toBe(2);

    const revision = (
      await t.db.query("select * from public.web_page_revisions where id = $1", [revisionId])
    ).rows[0];
    expect(revision).toMatchObject({
      page_id: id,
      kind: "published",
      document: { ...DOCUMENT, meta: META },
      template: "services",
      palette: "corporate_blue",
      company_name: "Acme Reformas",
      created_by: admin,
    });
    expect((await events(id)).at(-1)).toEqual({
      action: "publish",
      revision_id: revisionId,
      details: {},
      actor_id: admin,
    });
  });

  it("republish moves the old pointer to previous_published_revision_id", async () => {
    const id = await createPage();
    const first = await publish(admin, id);
    await unpublish(admin, id);
    const second = await publish(admin, id);
    expect(second).not.toBe(first);
    const row = await page(id);
    expect(row).toMatchObject({
      status: "published",
      published_revision_id: second,
      previous_published_revision_id: first,
    });
    const third = await publish(admin, id);
    expect(await page(id)).toMatchObject({ published_revision_id: third, previous_published_revision_id: second });
  });

  it("slug change after publish is rejected", async () => {
    const id = await createPage("bloqueado");
    await publish(admin, id);
    await expect(updateSettings(editor, id, 1, META, "otro-nombre")).rejects.toThrow(SLUG_LOCKED);
    // Still locked once unpublished: the slug was public.
    await unpublish(admin, id);
    await expect(updateSettings(admin, id, 1, META, "otro-nombre")).rejects.toThrow(SLUG_LOCKED);
    expect((await page(id)).slug).toBe("bloqueado");
    // Meta can still change when the slug stays.
    expect(await updateSettings(editor, id, 1, META, "bloqueado")).toBe(2);
  });

  it("draft changes after publish do not alter the published revision", async () => {
    const id = await createPage("instantanea");
    await publish(admin, id);
    await updateSettings(editor, id, 1, META, "instantanea");
    expect(await anonPublished("instantanea")).toEqual([{ document: DOCUMENT, company_name: "Acme Reformas" }]);
  });

  it("anon reads slug and the published revision only while published", async () => {
    const id = await createPage("publica");
    expect(await anonPublished("publica")).toEqual([]);
    await publish(admin, id);
    expect(await anonPublished("publica")).toHaveLength(1);
    expect(
      await asAnon(async () => (await t.db.query("select slug, status from public.web_pages where slug = 'publica'")).rows),
    ).toEqual([{ slug: "publica", status: "published" }]);
    // The draft and the preview token of the page row stay private.
    await asAnon(async () => {
      await expect(t.db.query("select preview_token from public.web_pages")).rejects.toThrow(/permission denied/i);
    });
    await asAnon(async () => {
      await expect(t.db.query("select draft_document from public.web_pages")).rejects.toThrow(/permission denied/i);
    });
  });

  it("unpublish hides the revision from anon", async () => {
    const id = await createPage("ocultable");
    const revisionId = await publish(admin, id);
    await unpublish(admin, id);
    expect(await page(id)).toMatchObject({ status: "unpublished", published_revision_id: revisionId });
    expect(await anonPublished("ocultable")).toEqual([]);
    expect(
      await asAnon(
        async () =>
          (await t.db.query("select 1 from public.web_page_revisions where id = $1", [revisionId])).rows,
      ),
    ).toEqual([]);
    expect((await events(id)).at(-1)).toMatchObject({ action: "unpublish", revision_id: revisionId, actor_id: admin });
    // Only from published.
    await expect(unpublish(admin, id)).rejects.toThrow(/Solo se puede despublicar una landing publicada\./);
  });

  it("editor and employee cannot unpublish", async () => {
    const id = await createPage();
    await publish(admin, id);
    await expect(unpublish(editor, id)).rejects.toThrow(/El usuario no puede despublicar\./);
    await expect(unpublish(employee, id)).rejects.toThrow(/El usuario no puede despublicar\./);
    expect((await page(id)).status).toBe("published");
  });

  it("publishes a null company name when the trade name is blank", async () => {
    const id = await createPage();
    await withRollback(t.db, async () => {
      await t.db.exec("update public.company_settings set trade_name = '   '");
      const { rows } = await t.db.query<{ rev: string }>(
        "select set_config('request.jwt.claim.sub', $1, true), public.publish_web_page($2, 1) as rev",
        [admin, id],
      );
      const revision = await t.db.query("select company_name from public.web_page_revisions where id = $1", [
        rows[0]!.rev,
      ]);
      expect(revision.rows).toEqual([{ company_name: null }]);
    });
  });

  it("anon cannot execute any of the RPCs", async () => {
    const id = await createPage();
    for (const sql of [
      "select public.update_web_page_settings($1, 1, '{}', null)",
      "select public.create_web_page_preview_token($1)",
      "select public.publish_web_page($1, 1)",
      "select public.unpublish_web_page($1)",
    ]) {
      await asAnon(async () => {
        await expect(t.db.query(sql, [id]), sql).rejects.toThrow(/permission denied for function/i);
      });
    }
  });

  it("anon reads public_name of a published page and not of a draft", async () => {
    const published = await createPage("nombre-publico");
    await publish(admin, published);
    await createPage("nombre-borrador");
    expect(
      await asAnon(
        async () =>
          (
            await t.db.query(
              "select slug, public_name from public.web_pages where slug in ('nombre-publico', 'nombre-borrador')",
            )
          ).rows,
      ),
    ).toEqual([{ slug: "nombre-publico", public_name: "Landing pública" }]);
  });

  it("anon sees no slug for a draft or an unpublished page", async () => {
    await createPage("solo-borrador");
    const hidden = await createPage("despublicada");
    await publish(admin, hidden);
    await unpublish(admin, hidden);
    expect(
      await asAnon(
        async () =>
          (
            await t.db.query("select slug from public.web_pages where slug in ('solo-borrador', 'despublicada')")
          ).rows,
      ),
    ).toEqual([]);
  });

  it("archived page cannot be published", async () => {
    const id = await createPage();
    await t.db.query("update public.web_pages set status = 'archived' where id = $1", [id]);
    await expect(publish(admin, id)).rejects.toThrow(/No se puede publicar una landing archivada\./);
    expect((await page(id)).published_revision_id).toBeNull();
  });

  it("rejects an unknown page", async () => {
    const missing = "00000000-0000-0000-0000-000000000000";
    await expect(publish(admin, missing)).rejects.toThrow(/La landing no existe\./);
    await expect(updateSettings(editor, missing, 1, {}, "da-igual")).rejects.toThrow(/La landing no existe\./);
    await expect(previewToken(editor, missing)).rejects.toThrow(/La landing no existe\./);
    await expect(unpublish(admin, missing)).rejects.toThrow(/La landing no existe\./);
  });

  it("is idempotent when the migration runs again", async () => {
    // The 3-argument publish signature from the first draft of 0018 must not survive a re-run.
    await t.db.exec(
      "create or replace function public.publish_web_page(uuid, int, text) returns uuid language sql as 'select null::uuid'",
    );
    await t.db.exec(fs.readFileSync(MIGRATION, "utf8"));
    const { rows } = await t.db.query<{ args: string }>(
      "select pg_get_function_identity_arguments(oid) as args from pg_proc where proname = 'publish_web_page'",
    );
    expect(rows).toEqual([{ args: "p_page_id uuid, p_expected_version integer" }]);
    const id = await createPage();
    expect(await publish(admin, id)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("normalises an over-long phase 1 seoTitle to 70 chars", async () => {
    const id = await createPage();
    const long = { ...DOCUMENT, meta: { ...META, seoTitle: "a".repeat(80), ogImage: null, favicon: null } };
    await t.db.query("update public.web_pages set draft_document = $2 where id = $1", [id, JSON.stringify(long)]);
    expect(webDocumentSchema.safeParse((await page(id)).draft_document).success).toBe(false);
    await t.db.exec(fs.readFileSync(MIGRATION, "utf8"));
    const doc = (await page(id)).draft_document;
    expect((doc.meta as { seoTitle: string }).seoTitle).toBe("a".repeat(70));
    expect(webDocumentSchema.safeParse(doc).success).toBe(true);
  });
});
