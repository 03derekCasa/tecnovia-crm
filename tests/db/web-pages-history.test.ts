import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, withRollback, type TestDb } from "./harness";

const MIGRATION = path.resolve(__dirname, "../../supabase/migrations/0022_web_pages_history.sql");
const DOC_A = { schemaVersion: 1, meta: {}, sections: [] };
const DOC_B = { schemaVersion: 1, meta: { seoTitle: "B" }, sections: [] };
const DOC_C = { schemaVersion: 1, meta: { seoTitle: "C" }, sections: [] };
const NO_PERMISSION = "No tienes permiso para gestionar páginas web";
const CONFLICT = /Otra persona ha modificado esta landing\. Recarga para ver los cambios\./;

type Revision = { id: string; kind: string; template: string; palette: string; document: unknown };

describe("web pages migration 0022: revision history RPCs", () => {
  let t: TestDb;
  let admin: string;
  let editor: string;
  let n = 0;

  // create_web_page seeds one `saved` revision; drop it so each test controls the whole history.
  const createPage = async (slug = `historia-${++n}`) => {
    const id = await t.as(editor, async (tx) =>
      (
        await tx.query<{ id: string }>(
          "select public.create_web_page('Landing interna', 'Landing pública', null, null, $1, 'services', 'corporate_blue', $2) as id",
          [slug, JSON.stringify(DOC_A)],
        )
      ).rows[0]!.id,
    );
    await t.db.query("delete from public.web_page_revisions where page_id = $1", [id]);
    return id;
  };
  const page = async (id: string) =>
    (
      await t.db.query<{
        draft_version: number;
        draft_document: unknown;
        template: string;
        palette: string;
        published_revision_id: string | null;
        previous_published_revision_id: string | null;
        updated_by: string;
      }>("select * from public.web_pages where id = $1", [id])
    ).rows[0]!;
  // Tie-break `kind desc` only orders the saved/restored pair a restore writes in one transaction (same ms in PGlite).
  const revisions = async (id: string) =>
    (
      await t.db.query<Revision>(
        "select id, kind, template, palette, document from public.web_page_revisions where page_id = $1 order by created_at, kind desc",
        [id],
      )
    ).rows;
  const events = async (id: string) =>
    (
      await t.db.query<{ action: string; revision_id: string | null; actor_id: string }>(
        "select action, revision_id, actor_id from public.web_page_events where page_id = $1 order by created_at, id",
        [id],
      )
    ).rows;
  const setDraft = (id: string, doc: unknown, template = "services", palette = "corporate_blue") =>
    t.db.query(
      "update public.web_pages set draft_document = $2, template = $3, palette = $4, draft_version = draft_version + 1 where id = $1",
      [id, JSON.stringify(doc), template, palette],
    );

  // PGlite timestamps (now() and clock_timestamp()) have millisecond resolution, so writes from separate
  // transactions are spaced by a few ms to get distinct created_at values; production has microseconds.
  const asSpaced = async <T>(userId: string, fn: Parameters<typeof t.as<T>>[1]) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return t.as(userId, fn);
  };

  const save = (userId: string, id: string, version = 1) =>
    asSpaced(userId, async (tx) =>
      (await tx.query<{ r: string }>("select public.save_web_page_revision($1, $2) as r", [id, version])).rows[0]!.r,
    );
  const restore = (userId: string, id: string, revisionId: string, version: number, doc: unknown) =>
    asSpaced(userId, async (tx) =>
      (
        await tx.query<{ v: number }>("select public.restore_web_page_revision($1, $2, $3, $4) as v", [
          id,
          revisionId,
          version,
          JSON.stringify(doc),
        ])
      ).rows[0]!.v,
    );
  const publish = (id: string, version = 1) =>
    asSpaced(admin, async (tx) =>
      (await tx.query<{ r: string }>("select public.publish_web_page($1, $2) as r", [id, version])).rows[0]!.r,
    );
  const rollback = (userId: string, id: string) =>
    t.as(userId, async (tx) =>
      (await tx.query<{ r: string }>("select public.rollback_web_page_publish($1) as r", [id])).rows[0]!.r,
    );
  const list = (userId: string, id: string) =>
    t.as(userId, async (tx) =>
      (
        await tx.query<{ id: string; kind: string; template: string; palette: string; author_name: string | null }>(
          "select id, kind, template, palette, author_name from public.list_web_page_revisions($1)",
          [id],
        )
      ).rows,
    );

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    editor = await t.createUser({ email: "web@test.dev", flags: { can_manage_web: true } });
    await t.db.exec("update public.profiles set first_name = 'Ana', last_name = 'Admin' where email = 'admin@test.dev'");
  });
  afterAll(async () => {
    await t.close();
  });

  it("save creates a saved revision and keeps the draft version", async () => {
    const id = await createPage();
    const rev = await save(editor, id);
    expect(await revisions(id)).toEqual([
      { id: rev, kind: "saved", template: "services", palette: "corporate_blue", document: DOC_A },
    ]);
    expect((await page(id)).draft_version).toBe(1);
    expect(await events(id)).toEqual([]);
  });

  it("save with a stale version fails with the conflict text", async () => {
    const id = await createPage();
    await setDraft(id, DOC_B);
    await expect(save(editor, id, 1)).rejects.toThrow(CONFLICT);
    expect(await revisions(id)).toEqual([]);
  });

  it("save is rejected for archived, unknown pages and non-editors", async () => {
    const id = await createPage();
    const employee = await t.createUser({ email: `emp${++n}@test.dev` });
    await expect(save(employee, id)).rejects.toThrow(NO_PERMISSION);
    await expect(save(editor, "00000000-0000-0000-0000-000000000000")).rejects.toThrow("La landing no existe.");
    await t.db.query("update public.web_pages set status = 'archived' where id = $1", [id]);
    await expect(save(editor, id)).rejects.toThrow("No se puede guardar una versión de una landing archivada.");
  });

  it("restore as admin replaces draft, template and palette and logs the history", async () => {
    const id = await createPage();
    const old = await save(editor, id); // saved: DOC_A / services / corporate_blue
    await t.db.query(
      "update public.web_pages set template = 'campaign', palette = 'creative_pulse' where id = $1",
      [id],
    );
    await setDraft(id, DOC_B, "campaign", "creative_pulse"); // version 2

    expect(await restore(admin, id, old, 2, DOC_C)).toBe(3);

    const row = await page(id);
    expect(row).toMatchObject({
      draft_version: 3,
      draft_document: DOC_C,
      template: "services",
      palette: "corporate_blue",
      updated_by: admin,
    });
    const revs = await revisions(id);
    expect(revs.map((r) => r.kind)).toEqual(["saved", "saved", "restored"]);
    expect(revs[1]).toMatchObject({ document: DOC_B, template: "campaign", palette: "creative_pulse" });
    expect(revs[2]).toMatchObject({ document: DOC_C, template: "services", palette: "corporate_blue" });
    expect(await events(id)).toEqual([{ action: "restore", revision_id: old, actor_id: admin }]);
  });

  it("restore right after a save of the same draft adds no extra saved revision", async () => {
    const id = await createPage();
    const first = await save(editor, id);
    await setDraft(id, DOC_B);
    await save(editor, id, 2);
    await restore(admin, id, first, 2, DOC_A);
    expect((await revisions(id)).map((r) => r.kind)).toEqual(["saved", "saved", "restored"]);
  });

  it("restore keeps the old draft when only the template or palette differs from the newest revision", async () => {
    const id = await createPage();
    const rev = await save(editor, id);
    await t.db.query("update public.web_pages set template = 'campaign', palette = 'natural_earth' where id = $1", [id]);
    await restore(admin, id, rev, 1, DOC_A);
    const revs = await revisions(id);
    expect(revs.map((r) => r.kind)).toEqual(["saved", "saved", "restored"]);
    expect(revs[1]).toMatchObject({ document: DOC_A, template: "campaign", palette: "natural_earth" });
    expect(await page(id)).toMatchObject({ template: "services", palette: "corporate_blue" });
  });

  it("restore rejects a stale version, a foreign revision, a bad document and non-admins", async () => {
    const id = await createPage();
    const other = await createPage();
    const own = await save(editor, id);
    const foreign = await save(editor, other);

    await expect(restore(admin, id, own, 5, DOC_A)).rejects.toThrow(CONFLICT);
    await expect(restore(admin, id, foreign, 1, DOC_A)).rejects.toThrow("La versión no pertenece a esta landing.");
    await expect(restore(admin, id, own, 1, [])).rejects.toThrow(
      "Esta versión no se puede restaurar porque su contenido ya no es válido.",
    );
    await expect(restore(editor, id, own, 1, DOC_A)).rejects.toThrow("El usuario no puede restaurar versiones.");
    expect((await page(id)).draft_version).toBe(1);
    expect((await revisions(id)).map((r) => r.kind)).toEqual(["saved"]);
  });

  it("rollback points at the first published revision after two publishes", async () => {
    const id = await createPage();
    const first = await publish(id);
    const second = await publish(id);
    expect((await page(id)).previous_published_revision_id).toBe(first);

    expect(await rollback(admin, id)).toBe(first);
    expect(await page(id)).toMatchObject({
      published_revision_id: first,
      previous_published_revision_id: null,
      updated_by: admin,
    });
    expect((await events(id)).at(-1)).toEqual({ action: "rollback", revision_id: first, actor_id: admin });
    expect(second).not.toBe(first);

    await expect(rollback(admin, id)).rejects.toThrow("No hay una versión publicada anterior.");
  });

  it("rollback needs a published page and an admin", async () => {
    const id = await createPage();
    await expect(rollback(admin, id)).rejects.toThrow("Solo se puede volver atrás con la landing publicada.");
    await publish(id);
    await publish(id);
    await expect(rollback(editor, id)).rejects.toThrow("El usuario no puede volver a una versión anterior.");
  });

  it("list returns newest first with author names, falling back to the email", async () => {
    const id = await createPage();
    const a = await save(editor, id);
    const b = await publish(id);
    const c = await save(admin, id);
    const rows = await list(editor, id);
    expect(rows.map((r) => r.id)).toEqual([c, b, a]);
    expect(rows.map((r) => r.kind)).toEqual(["saved", "published", "saved"]);
    expect(rows.map((r) => r.author_name)).toEqual(["Ana Admin", "Ana Admin", "web@test.dev"]);
    expect(rows[0]).toMatchObject({ template: "services", palette: "corporate_blue" });

    const employee = await t.createUser({ email: `emp${++n}@test.dev` });
    await expect(list(employee, id)).rejects.toThrow(NO_PERMISSION);
  });

  const lastChange = async (id: string) =>
    (
      await t.as(editor, async (tx) =>
        (
          await tx.query<{ author_name: string | null; updated_at: Date }>(
            "select * from public.web_page_last_change($1)",
            [id],
          )
        ).rows,
      )
    );
  const draftUpdatedAt = async (id: string) =>
    (
      await t.db.query<{ draft_updated_at: Date }>("select draft_updated_at from public.web_pages where id = $1", [id])
    ).rows[0]!.draft_updated_at;

  it("last change names the creator right after the page is created", async () => {
    const id = await createPage();
    const rows = await lastChange(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.author_name).toBe("web@test.dev");
    expect(rows[0]!.updated_at).toEqual(await draftUpdatedAt(id));
    expect(rows[0]!.updated_at).toBeInstanceOf(Date);
  });

  it("last change keeps the draft author through publish, preview link and rollback, and moves on restore", async () => {
    const id = await createPage();
    const rev = await save(editor, id);
    await asSpaced(editor, (tx) =>
      tx.query("select public.save_web_page_draft($1, 1, $2)", [id, JSON.stringify(DOC_B)]),
    );
    const savedAt = await draftUpdatedAt(id);
    expect((await lastChange(id))[0]).toEqual({ author_name: "web@test.dev", updated_at: savedAt });

    await publish(id, 2);
    await publish(id, 2);
    await asSpaced(admin, (tx) => tx.query("select public.create_web_page_preview_token($1)", [id]));
    await asSpaced(admin, (tx) => tx.query("select public.rollback_web_page_publish($1)", [id]));
    expect((await page(id)).updated_by).toBe(admin);
    expect((await lastChange(id))[0]).toEqual({ author_name: "web@test.dev", updated_at: savedAt });

    await restore(admin, id, rev, 2, DOC_A);
    const [after] = await lastChange(id);
    expect(after!.author_name).toBe("Ana Admin");
    expect(after!.updated_at.getTime()).toBeGreaterThan(savedAt.getTime());
  });

  it("anon cannot execute any of the functions", async () => {
    const id = await createPage();
    for (const sql of [
      "select public.save_web_page_revision($1, 1)",
      "select public.restore_web_page_revision($1, $1, 1, '{}')",
      "select public.rollback_web_page_publish($1)",
      "select * from public.list_web_page_revisions($1)",
      "select * from public.web_page_last_change($1)",
      "select private.profile_display_name(null)",
    ]) {
      await withRollback(t.db, async () => {
        await t.db.exec("SET LOCAL ROLE anon");
        await expect(t.db.query(sql, [id]), sql).rejects.toThrow(/permission denied/i);
      });
    }
  });

  it("the display name helper is internal: authenticated cannot execute it", async () => {
    await expect(
      t.as(admin, (tx) => tx.query("select private.profile_display_name($1)", [admin])),
    ).rejects.toThrow(/permission denied/i);
  });

  it("is idempotent when the migration runs again", async () => {
    await t.db.exec(fs.readFileSync(MIGRATION, "utf8"));
    const id = await createPage();
    expect(await save(editor, id)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
