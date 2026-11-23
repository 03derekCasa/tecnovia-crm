import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, withRollback, type TestDb } from "./harness";

const MIGRATION = path.resolve(__dirname, "../../supabase/migrations/0020_web_media_storage.sql");
const DOCUMENT = { schemaVersion: 1, meta: {}, sections: [] };
const MIMES = ["image/jpeg", "image/png", "image/webp"];

type Bucket = { id: string; public: boolean; file_size_limit: string | null; allowed_mime_types: string[] };

describe("web media migration 0020: buckets and media columns", () => {
  let t: TestDb;
  let editor: string;
  let employee: string;
  let pageId: string;

  const buckets = async () =>
    (
      await t.db.query<Bucket>(
        "select id, public, file_size_limit::text, allowed_mime_types from storage.buckets where id in ('web-media', 'web-public') order by id",
      )
    ).rows;
  const insertMedia = (extra = "", values: unknown[] = []) => (tx: { query: TestDb["db"]["query"] }) =>
    tx.query(
      `insert into public.web_media (page_id, storage_path, mime, width, height, bytes${extra ? ", " + extra : ""})
       values ($1, 'p/a.webp', 'image/webp', 10, 10, 100${values.length ? ", " + values.map((_, i) => `$${i + 2}`).join(", ") : ""})`,
      [pageId, ...values],
    );

  beforeAll(async () => {
    t = await createTestDb();
    editor = await t.createUser({ email: "web@test.dev", flags: { can_manage_web: true } });
    employee = await t.createUser({ email: "employee@test.dev" });
    pageId = await t.as(editor, async (tx) =>
      (
        await tx.query<{ id: string }>(
          "select public.create_web_page('Interna', 'Pública', null, null, 'media', 'services', 'corporate_blue', $1) as id",
          [JSON.stringify(DOCUMENT)],
        )
      ).rows[0]!.id,
    );
  });
  afterAll(async () => {
    await t.close();
  });

  it("creates the private and public buckets with the right limits", async () => {
    expect(await buckets()).toEqual([
      { id: "web-media", public: false, file_size_limit: "10485760", allowed_mime_types: MIMES },
      { id: "web-public", public: true, file_size_limit: null, allowed_mime_types: MIMES },
    ]);
  });

  it("re-running the migration restores drifted bucket settings", async () => {
    await t.db.exec("update storage.buckets set public = true, file_size_limit = 1, allowed_mime_types = null where id = 'web-media'");
    await t.db.exec(fs.readFileSync(MIGRATION, "utf8"));
    expect(await buckets()).toEqual([
      { id: "web-media", public: false, file_size_limit: "10485760", allowed_mime_types: MIMES },
      { id: "web-public", public: true, file_size_limit: null, allowed_mime_types: MIMES },
    ]);
  });

  it("editor inserts and selects a media row; alt defaults to empty and original_name to null", async () => {
    await t.as(editor, insertMedia());
    const rows = await t.as(editor, async (tx) =>
      (
        await tx.query<{ alt: string; original_name: string | null }>(
          "select alt, original_name from public.web_media where page_id = $1",
          [pageId],
        )
      ).rows,
    );
    expect(rows).toEqual([{ alt: "", original_name: null }]);
  });

  it("stores alt and original_name and caps original_name at 200 characters", async () => {
    await t.as(editor, insertMedia("alt, original_name", ["Fachada", "a".repeat(200)]));
    await expect(t.as(editor, insertMedia("original_name", ["a".repeat(201)]))).rejects.toThrow(
      /web_media_original_name_check/,
    );
  });

  it("plain employee cannot select or insert media rows", async () => {
    expect(
      await t.as(employee, async (tx) => (await tx.query("select id from public.web_media")).rows),
    ).toEqual([]);
    await expect(t.as(employee, insertMedia())).rejects.toThrow();
  });

  it("anon cannot select or insert media rows", async () => {
    const asAnon = async <T>(fn: () => Promise<T>) =>
      withRollback(t.db, async () => {
        await t.db.exec("SET LOCAL ROLE anon");
        return fn();
      });
    await expect(asAnon(() => t.db.query("select id from public.web_media"))).rejects.toThrow();
    await expect(asAnon(() => insertMedia()(t.db))).rejects.toThrow();
  });
});
