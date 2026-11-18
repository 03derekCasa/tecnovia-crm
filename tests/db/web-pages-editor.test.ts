import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, withRollback, type TestDb } from "./harness";

const MIGRATION = path.resolve(__dirname, "../../supabase/migrations/0019_web_pages_editor.sql");
const DOCUMENT = { schemaVersion: 1, meta: {}, sections: [] };
const EDITED = {
  schemaVersion: 1,
  meta: { seoTitle: "Reformas" },
  sections: [{ id: "hero-1", type: "hero", hidden: false }],
};
const CONFLICT = /Otra persona ha modificado esta landing\. Recarga para ver los cambios\./;
const ARCHIVED = /No se puede editar una landing archivada\./;

type Page = {
  template: string;
  palette: string;
  draft_version: number;
  draft_document: unknown;
};

describe("web pages migration 0019: draft and design RPCs", () => {
  let t: TestDb;
  let admin: string;
  let editor: string;
  let employee: string;
  let n = 0;

  const createPage = (slug = `editor-${++n}`) =>
    t.as(editor, async (tx) =>
      (
        await tx.query<{ id: string }>(
          "select public.create_web_page('Landing interna', 'Landing pública', null, null, $1, 'services', 'corporate_blue', $2) as id",
          [slug, JSON.stringify(DOCUMENT)],
        )
      ).rows[0]!.id,
    );
  const page = async (id: string) =>
    (
      await t.db.query<Page>(
        "select template, palette, draft_version, draft_document from public.web_pages where id = $1",
        [id],
      )
    ).rows[0]!;
  const events = async (id: string) =>
    (
      await t.db.query<{ action: string; details: unknown; actor_id: string }>(
        "select action, details, actor_id from public.web_page_events where page_id = $1 order by created_at, id",
        [id],
      )
    ).rows;

  const saveDraft = (userId: string, id: string, version: number, doc: unknown) =>
    t.as(userId, async (tx) =>
      (
        await tx.query<{ v: number }>("select public.save_web_page_draft($1, $2, $3) as v", [
          id,
          version,
          JSON.stringify(doc),
        ])
      ).rows[0]!.v,
    );
  const changeDesign = (userId: string, id: string, version: number, template: string, palette: string, doc: unknown) =>
    t.as(userId, async (tx) =>
      (
        await tx.query<{ v: number }>("select public.change_web_page_design($1, $2, $3, $4, $5) as v", [
          id,
          version,
          template,
          palette,
          JSON.stringify(doc),
        ])
      ).rows[0]!.v,
    );
  const publish = (id: string, version: number) =>
    t.as(admin, async (tx) =>
      (await tx.query<{ rev: string }>("select public.publish_web_page($1, $2) as rev", [id, version])).rows[0]!.rev,
    );
  const asAnon = async <T>(fn: () => Promise<T>) =>
    withRollback(t.db, async () => {
      await t.db.exec("SET LOCAL ROLE anon");
      return fn();
    });

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    editor = await t.createUser({ email: "web@test.dev", flags: { can_manage_web: true } });
    employee = await t.createUser({ email: "employee@test.dev" });
  });
  afterAll(async () => {
    await t.close();
  });

  it("editor saves the draft and gets version + 1 with the stored document, no event", async () => {
    const id = await createPage();
    expect(await saveDraft(editor, id, 1, EDITED)).toBe(2);
    expect(await page(id)).toEqual({
      template: "services",
      palette: "corporate_blue",
      draft_version: 2,
      draft_document: EDITED,
    });
    // The whole document is replaced, not merged.
    expect(await saveDraft(admin, id, 2, DOCUMENT)).toBe(3);
    expect((await page(id)).draft_document).toEqual(DOCUMENT);
    expect(await events(id)).toEqual([]);
  });

  it("stale version raises the conflict message and changes nothing", async () => {
    const id = await createPage();
    await saveDraft(editor, id, 1, EDITED);
    await expect(saveDraft(admin, id, 1, DOCUMENT)).rejects.toThrow(CONFLICT);
    await expect(changeDesign(admin, id, 1, "product", "natural_earth", DOCUMENT)).rejects.toThrow(CONFLICT);
    expect(await page(id)).toEqual({
      template: "services",
      palette: "corporate_blue",
      draft_version: 2,
      draft_document: EDITED,
    });
    expect(await events(id)).toEqual([]);
  });

  it("rejects a document that is not a JSON object", async () => {
    const id = await createPage();
    await expect(saveDraft(editor, id, 1, [])).rejects.toThrow(/El contenido de la landing no es válido\./);
    await expect(changeDesign(editor, id, 1, "product", "natural_earth", "x")).rejects.toThrow(
      /El contenido de la landing no es válido\./,
    );
    expect((await page(id)).draft_version).toBe(1);
  });

  it("plain employee cannot execute either RPC", async () => {
    const id = await createPage();
    await expect(saveDraft(employee, id, 1, EDITED)).rejects.toThrow(/permiso/i);
    await expect(changeDesign(employee, id, 1, "product", "natural_earth", EDITED)).rejects.toThrow(/permiso/i);
    expect(await page(id)).toMatchObject({ template: "services", draft_version: 1, draft_document: DOCUMENT });
  });

  it("anon cannot execute either RPC", async () => {
    const id = await createPage();
    for (const sql of [
      "select public.save_web_page_draft($1, 1, '{}')",
      "select public.change_web_page_design($1, 1, 'product', 'natural_earth', '{}')",
    ]) {
      await asAnon(async () => {
        await expect(t.db.query(sql, [id]), sql).rejects.toThrow(/permission denied for function/i);
      });
    }
  });

  it("archived page is refused by both RPCs", async () => {
    const id = await createPage();
    await t.db.query("update public.web_pages set status = 'archived' where id = $1", [id]);
    await expect(saveDraft(editor, id, 1, EDITED)).rejects.toThrow(ARCHIVED);
    await expect(changeDesign(editor, id, 1, "product", "natural_earth", EDITED)).rejects.toThrow(ARCHIVED);
    expect(await page(id)).toMatchObject({ template: "services", draft_version: 1, draft_document: DOCUMENT });
  });

  it("rejects an unknown page", async () => {
    const missing = "00000000-0000-0000-0000-000000000000";
    await expect(saveDraft(editor, missing, 1, EDITED)).rejects.toThrow(/La landing no existe\./);
    await expect(changeDesign(editor, missing, 1, "product", "natural_earth", EDITED)).rejects.toThrow(
      /La landing no existe\./,
    );
  });

  it("design change updates template, palette and document together and logs the event", async () => {
    const id = await createPage();
    expect(await changeDesign(editor, id, 1, "campaign", "creative_pulse", EDITED)).toBe(2);
    expect(await page(id)).toEqual({
      template: "campaign",
      palette: "creative_pulse",
      draft_version: 2,
      draft_document: EDITED,
    });
    expect(await events(id)).toEqual([
      {
        action: "design",
        details: {
          template: { from: "services", to: "campaign" },
          palette: { from: "corporate_blue", to: "creative_pulse" },
        },
        actor_id: editor,
      },
    ]);
  });

  it("invalid template or palette is rejected by the check constraints", async () => {
    const id = await createPage();
    await expect(changeDesign(editor, id, 1, "blog", "natural_earth", EDITED)).rejects.toThrow(
      /web_pages_template_check/,
    );
    await expect(changeDesign(editor, id, 1, "product", "neon", EDITED)).rejects.toThrow(/web_pages_palette_check/);
    expect(await page(id)).toMatchObject({ template: "services", palette: "corporate_blue", draft_version: 1 });
    expect(await events(id)).toEqual([]);
  });

  it("neither RPC alters the published revision", async () => {
    const id = await createPage();
    const revisionId = await publish(id, 1);
    expect(await saveDraft(editor, id, 1, EDITED)).toBe(2);
    expect(await changeDesign(editor, id, 2, "product", "natural_earth", EDITED)).toBe(3);
    const { rows } = await t.db.query(
      "select document, template, palette from public.web_page_revisions where id = $1",
      [revisionId],
    );
    expect(rows).toEqual([{ document: DOCUMENT, template: "services", palette: "corporate_blue" }]);
    expect(
      (await t.db.query("select published_revision_id from public.web_pages where id = $1", [id])).rows,
    ).toEqual([{ published_revision_id: revisionId }]);
  });

  it("is idempotent when the migration runs again", async () => {
    await t.db.exec(fs.readFileSync(MIGRATION, "utf8"));
    await t.db.exec(fs.readFileSync(MIGRATION, "utf8"));
    const id = await createPage();
    expect(await saveDraft(editor, id, 1, EDITED)).toBe(2);
    expect(await changeDesign(editor, id, 2, "product", "natural_earth", EDITED)).toBe(3);
    // Earlier actions are still accepted by the re-defined constraint.
    await t.as(editor, (tx) => tx.query("select public.create_web_page_preview_token($1)", [id]));
    expect((await events(id)).map((e) => e.action)).toEqual(["design", "preview_link"]);
  });
});
