import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string; code?: string } | null };

// In-memory stand-ins for the database tables and the two storage buckets the media code uses.
const { db, buckets, storageCalls, failures, copyLoad, requireUser, rpc, revalidatePath, makeFrom } = vi.hoisted(() => {
  const db: Record<string, Row[]> = { web_pages: [], web_media: [] };
  const buckets: Record<string, Map<string, Buffer>> = { "web-media": new Map(), "web-public": new Map() };
  const storageCalls: { bucket: string; method: string; args: unknown[] }[] = [];
  const failures: { copy: boolean; copyPath: string | null } = { copy: false, copyPath: null };
  // Copies running at the same time, and the most seen at once.
  const copyLoad = { active: 0, max: 0 };

  // Chainable PostgREST-like query over db[table]: select / insert / update with eq, in and order.
  const makeFrom = () =>
    vi.fn((table: string) => {
      let op: "select" | "insert" | "update" = "select";
      let payload: Row | Row[] | null = null;
      const filters: ((row: Row) => boolean)[] = [];
      let order: { column: string; ascending: boolean } | null = null;
      const run = (): Result => {
        const rows = (db[table] ??= []);
        if (op === "insert") {
          const inserted = (Array.isArray(payload) ? payload : [payload!]).map((row) => ({
            created_at: new Date().toISOString(),
            ...row,
          }));
          rows.push(...inserted);
          return { data: inserted, error: null };
        }
        const matched = rows.filter((row) => filters.every((f) => f(row)));
        if (op === "update") {
          for (const row of matched) Object.assign(row, payload);
          return { data: matched, error: null };
        }
        const sorted = order
          ? [...matched].sort((a, b) => {
              const cmp = String(a[order!.column]).localeCompare(String(b[order!.column]));
              return order!.ascending ? cmp : -cmp;
            })
          : matched;
        return { data: sorted.map((row) => ({ ...row })), error: null };
      };
      const q: Record<string, unknown> = {};
      q.select = vi.fn(() => q);
      q.insert = vi.fn((value: Row | Row[]) => ((op = "insert"), (payload = value), q));
      q.update = vi.fn((value: Row) => ((op = "update"), (payload = value), q));
      q.eq = vi.fn((column: string, value: unknown) => (filters.push((row) => row[column] === value), q));
      q.neq = vi.fn((column: string, value: unknown) => (filters.push((row) => row[column] !== value), q));
      q.in = vi.fn((column: string, values: unknown[]) => (filters.push((row) => values.includes(row[column])), q));
      q.order = vi.fn((column: string, options?: { ascending?: boolean }) => {
        order = { column, ascending: options?.ascending ?? true };
        return q;
      });
      q.abortSignal = vi.fn(() => q);
      const first = async () => {
        const result = run();
        return { data: (result.data as Row[])[0] ?? null, error: result.error };
      };
      q.maybeSingle = vi.fn(first);
      q.single = vi.fn(first);
      q.then = (ok: (r: Result) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, ko);
      return q;
    });

  return {
    db,
    buckets,
    storageCalls,
    failures,
    copyLoad,
    makeFrom,
    requireUser: vi.fn(),
    rpc: vi.fn(async (): Promise<Result> => ({ data: 5, error: null })),
    revalidatePath: vi.fn(),
  };
});

function bucketApi(bucket: string) {
  const files = buckets[bucket]!;
  const log = (method: string, ...args: unknown[]) => storageCalls.push({ bucket, method, args });
  return {
    createSignedUploadUrl: async (path: string) => {
      log("createSignedUploadUrl", path);
      return { data: { signedUrl: `https://storage.test/upload/${path}?token=tok`, token: "tok", path }, error: null };
    },
    download: async (path: string) => {
      log("download", path);
      const file = files.get(path);
      return file
        ? { data: new Blob([new Uint8Array(file)]), error: null }
        : { data: null, error: { message: "Object not found" } };
    },
    upload: async (path: string, body: Buffer, options?: unknown) => {
      log("upload", path, options);
      files.set(path, Buffer.from(body));
      return { data: { path }, error: null };
    },
    remove: async (paths: string[]) => {
      log("remove", paths);
      for (const path of paths) files.delete(path);
      return { data: [], error: null };
    },
    copy: async (from: string, to: string, options?: { destinationBucket?: string }) => {
      log("copy", from, to, options);
      copyLoad.active++;
      copyLoad.max = Math.max(copyLoad.max, copyLoad.active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      copyLoad.active--;
      if (failures.copy || failures.copyPath === from) return { data: null, error: { message: "copy failed" } };
      const file = files.get(from);
      if (!file) return { data: null, error: { message: "Object not found" } };
      buckets[options?.destinationBucket ?? bucket]!.set(to, file);
      return { data: { path: to }, error: null };
    },
    list: async (folder: string) => {
      log("list", folder);
      const prefix = `${folder}/`;
      const names = [...files.keys()].filter((p) => p.startsWith(prefix)).map((p) => ({ name: p.slice(prefix.length) }));
      return { data: names, error: null };
    },
    createSignedUrls: async (paths: string[], expiresIn: number) => {
      log("createSignedUrls", paths, expiresIn);
      return {
        data: paths.map((path) => ({ path, signedUrl: `https://signed.test/${path}?e=${expiresIn}`, error: null })),
        error: null,
      };
    },
    getPublicUrl: (path: string) => ({ data: { publicUrl: `https://public.test/${bucket}/${path}` } }),
  };
}

vi.mock("@/lib/auth", () => ({ requireUser }));
const sessionFrom = makeFrom();
const adminFrom = makeFrom();
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from: sessionFrom, rpc }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: adminFrom, storage: { from: (bucket: string) => bucketApi(bucket) } }),
}));
vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({ storage: { from: (bucket: string) => bucketApi(bucket) } }),
}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "crm.example.com" }) }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
}));

import { changeDesignAction, publishWebPageAction, saveDraftAction } from "@/app/(crm)/web-pages/actions";
import {
  createMediaUploadAction,
  ensureVariantAction,
  finalizeMediaUploadAction,
  listPageMediaAction,
} from "@/app/(crm)/web-pages/media-actions";
import { createDraftMediaResolver, publicMediaResolver } from "@/lib/services/web/media-resolvers";
import { demoDocument } from "@/lib/web/demo-content";
import type { MediaRef, WebDocument } from "@/lib/web/document";
import { variantKey, type Crop, type ImageRatio } from "@/lib/web/media/variants";

const PAGE_ID = "6f1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";
const OTHER_PAGE = "0b1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";
const MEDIA_ID = "7a1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";
const UPLOAD_ID = "8b1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";
const ORIGINAL = `${PAGE_ID}/originals/${UPLOAD_ID}`;
const FORMAT_MESSAGE = "Formato no admitido. Sube una imagen JPG, PNG o WebP.";
const PREPARE_MESSAGE = "No se pudieron preparar las imágenes para publicar.";

const asEmployee = (canManageWeb: boolean) =>
  requireUser.mockResolvedValue({ user: { id: "u1" }, profile: { id: "u1", role: "EMPLOYEE", can_manage_web: canManageWeb } });
const asAdmin = () =>
  requireUser.mockResolvedValue({ user: { id: "u1" }, profile: { id: "u1", role: "ADMIN", can_manage_web: false } });

const image = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } });
const calls = (method: string, bucket?: string) =>
  storageCalls.filter((c) => c.method === method && (!bucket || c.bucket === bucket));

/** A normalised source already stored for MEDIA_ID, with its row. */
async function seedMedia(
  width = 2000,
  height = 1500,
  variants: Record<string, number[]> = {},
  extra: Row = {},
) {
  buckets["web-media"]!.set(`${PAGE_ID}/${MEDIA_ID}/source.webp`, await image(width, height).webp().toBuffer());
  db.web_media!.push({
    id: MEDIA_ID,
    page_id: PAGE_ID,
    storage_path: `${PAGE_ID}/${MEDIA_ID}/source.webp`,
    variants,
    mime: "image/webp",
    width,
    height,
    bytes: 1000,
    alt: "",
    original_name: "foto.jpg",
    created_at: "2026-11-19T10:00:00Z",
    ...extra,
  });
}

function seedPage(document: WebDocument, template = "services") {
  db.web_pages!.push({
    id: PAGE_ID,
    internal_name: "Campaña",
    public_name: "Reformas Primavera",
    slug: "reformas-primavera",
    template,
    palette: "natural_earth",
    status: "draft",
    updated_at: "2026-11-17T10:00:00Z",
    objective: null,
    campaign: null,
    created_at: "2026-11-17T10:00:00Z",
    draft_document: document,
    draft_version: 4,
    preview_token: null,
    published_revision_id: null,
    previous_published_revision_id: null,
  });
}

const upload = (ratio: ImageRatio, crop: Crop | null = null, widths = [640, 1280, 1920]): MediaRef => ({
  source: "upload",
  id: MEDIA_ID,
  variant: variantKey(ratio, crop),
  widths,
});

/** Services demo with the hero image replaced and a privacy URL, so it passes the publish checks. */
function documentWithHero(ref: MediaRef, crop: Crop | null = null, alt = "Reforma"): WebDocument {
  const doc = demoDocument("services", "Reformas Primavera");
  return {
    ...doc,
    meta: { ...doc.meta, privacyUrl: "https://example.com/privacidad" },
    sections: doc.sections.map((s) => (s.type === "hero" ? { ...s, image: { media: ref, alt, crop } } : s)),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.web_pages = [];
  db.web_media = [];
  buckets["web-media"]!.clear();
  buckets["web-public"]!.clear();
  storageCalls.length = 0;
  failures.copy = false;
  failures.copyPath = null;
  // `active` is not reset: copies a failed publish left running still finish after their test.
  copyLoad.max = 0;
  rpc.mockResolvedValue({ data: 5, error: null });
});

describe("createMediaUploadAction", () => {
  it("refuses an 11 MB file before issuing an upload URL", async () => {
    asEmployee(true);
    seedPage(demoDocument("services", "Reformas Primavera"));
    const result = await createMediaUploadAction(PAGE_ID, { size: 11 * 1024 * 1024 });
    expect(result).toEqual({ ok: false, message: "La imagen supera los 10 MB." });
    expect(calls("createSignedUploadUrl")).toEqual([]);
  });

  it("refuses users without the web permission", async () => {
    asEmployee(false);
    await expect(createMediaUploadAction(PAGE_ID, { size: 1000 })).rejects.toThrow(
      "NEXT_REDIRECT /dashboard",
    );
    expect(calls("createSignedUploadUrl")).toEqual([]);
  });

  it("refuses a page id that is not a UUID before any query", async () => {
    asEmployee(true);
    const result = await createMediaUploadAction("not-a-uuid", { size: 1000 });
    expect(result).toEqual({ ok: false, message: "La landing no existe." });
    expect(sessionFrom).not.toHaveBeenCalled();
    expect(storageCalls).toEqual([]);
  });

  it("refuses a page that does not exist", async () => {
    asEmployee(true);
    const result = await createMediaUploadAction(PAGE_ID, { size: 1000 });
    expect(result).toEqual({ ok: false, message: "La landing no existe." });
    expect(calls("createSignedUploadUrl")).toEqual([]);
  });

  it("issues a signed upload URL under the page's originals folder", async () => {
    asEmployee(true);
    seedPage(demoDocument("services", "Reformas Primavera"));
    const result = await createMediaUploadAction(PAGE_ID, { size: 1000 });
    expect(result.ok).toBe(true);
    const data = result.ok ? result.data! : null;
    expect(data?.path).toMatch(new RegExp(`^${PAGE_ID}/originals/[0-9a-f-]{36}$`));
    expect(data?.token).toBe("tok");
    expect(calls("createSignedUploadUrl", "web-media")).toHaveLength(1);
  });
});

describe("finalizeMediaUploadAction", () => {
  it.each([
    `${OTHER_PAGE}/originals/${UPLOAD_ID}`,
    `${PAGE_ID}/${MEDIA_ID}/source.webp`,
    `${PAGE_ID}/originals/../../${OTHER_PAGE}/originals/${UPLOAD_ID}`,
    `${PAGE_ID}/originals/${UPLOAD_ID}/x`,
  ])("refuses %s without reading it", async (path) => {
    asEmployee(true);
    const result = await finalizeMediaUploadAction(PAGE_ID, { path, fileName: "foto.jpg" });
    expect(result).toEqual({ ok: false, message: "El archivo subido no es válido." });
    expect(storageCalls).toEqual([]);
  });

  it("rejects HTML bytes named .jpg with the format message, deletes the original and stores nothing", async () => {
    asEmployee(true);
    buckets["web-media"]!.set(ORIGINAL, Buffer.from("<!doctype html><html><body>hola</body></html>"));
    const result = await finalizeMediaUploadAction(PAGE_ID, { path: ORIGINAL, fileName: "foto.jpg" });
    expect(result).toEqual({ ok: false, message: FORMAT_MESSAGE });
    expect(buckets["web-media"]!.size).toBe(0);
    expect(db.web_media).toEqual([]);
  });

  it("stores the normalised source and the row, and deletes the original", async () => {
    asEmployee(true);
    buckets["web-media"]!.set(ORIGINAL, await image(3000, 2000).jpeg().toBuffer());
    const result = await finalizeMediaUploadAction(PAGE_ID, { path: ORIGINAL, fileName: "  foto.jpg " });
    expect(result.ok).toBe(true);
    const media = result.ok ? result.data!.media : null;
    expect(media).toMatchObject({ width: 2560, height: 1707, alt: "", originalName: "foto.jpg" });
    expect(buckets["web-media"]!.has(ORIGINAL)).toBe(false);
    const source = buckets["web-media"]!.get(`${PAGE_ID}/${media!.id}/source.webp`)!;
    expect((await sharp(source).metadata()).format).toBe("webp");
    expect(db.web_media).toHaveLength(1);
    expect(db.web_media![0]).toMatchObject({
      id: media!.id,
      page_id: PAGE_ID,
      storage_path: `${PAGE_ID}/${media!.id}/source.webp`,
      mime: "image/webp",
      width: 2560,
      height: 1707,
      bytes: source.length,
      created_by: "u1",
      original_name: "foto.jpg",
      variants: {},
    });
    const thumb = await sharp(buckets["web-media"]!.get(`${PAGE_ID}/${media!.id}/thumb.webp`)!).metadata();
    expect([thumb.format, thumb.width, thumb.height]).toEqual(["webp", 320, 213]);
    expect(media!.thumbnailUrl).toBe(`https://signed.test/${PAGE_ID}/${media!.id}/thumb.webp?e=3600`);
    expect(media!.sourceUrl).toBe(`https://signed.test/${PAGE_ID}/${media!.id}/source.webp?e=3600`);
  });

  it("never enlarges the thumbnail of a small image", async () => {
    asEmployee(true);
    buckets["web-media"]!.set(ORIGINAL, await image(200, 100).png().toBuffer());
    const result = await finalizeMediaUploadAction(PAGE_ID, { path: ORIGINAL, fileName: "icono.png" });
    const id = result.ok ? result.data!.media.id : "";
    const thumb = await sharp(buckets["web-media"]!.get(`${PAGE_ID}/${id}/thumb.webp`)!).metadata();
    expect([thumb.width, thumb.height]).toEqual([200, 100]);
  });
});

describe("listPageMediaAction", () => {
  it("lists the page's media newest first with signed thumbnails and sources in one call", async () => {
    asEmployee(true);
    await seedMedia();
    db.web_media!.push({ ...db.web_media![0]!, id: UPLOAD_ID, created_at: "2026-11-19T12:00:00Z", alt: "Nueva" });
    db.web_media!.push({ ...db.web_media![0]!, id: "9c1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e", page_id: OTHER_PAGE });
    const result = await listPageMediaAction(PAGE_ID);
    const items = result.ok ? result.data!.items : [];
    expect(items.map((i) => i.id)).toEqual([UPLOAD_ID, MEDIA_ID]);
    expect(items[0]).toEqual({
      id: UPLOAD_ID,
      width: 2000,
      height: 1500,
      alt: "Nueva",
      originalName: "foto.jpg",
      thumbnailUrl: `https://signed.test/${PAGE_ID}/${UPLOAD_ID}/thumb.webp?e=3600`,
      sourceUrl: `https://signed.test/${PAGE_ID}/${UPLOAD_ID}/source.webp?e=3600`,
    });
    expect(calls("createSignedUrls")).toHaveLength(1);
  });
});

describe("ensureVariantAction", () => {
  it("renders only the missing widths, records them and returns the reference", async () => {
    asEmployee(true);
    const key = variantKey("4x3", null);
    await seedMedia(2000, 1500, { [key]: [640] });
    const result = await ensureVariantAction(PAGE_ID, { mediaId: MEDIA_ID, ratio: "4x3", crop: null });
    expect(result).toEqual({
      ok: true,
      message: "Encuadre aplicado",
      data: { ref: { source: "upload", id: MEDIA_ID, variant: key, widths: [640, 1280, 1920] } },
    });
    expect(calls("upload").map((c) => c.args[0])).toEqual([
      `${PAGE_ID}/${MEDIA_ID}/${key}-1280.webp`,
      `${PAGE_ID}/${MEDIA_ID}/${key}-1920.webp`,
    ]);
    const rendered = await sharp(buckets["web-media"]!.get(`${PAGE_ID}/${MEDIA_ID}/${key}-1280.webp`)!).metadata();
    expect([rendered.width, rendered.height]).toEqual([1280, 960]);
    expect(db.web_media![0]!.variants).toEqual({ [key]: [640, 1280, 1920] });
  });

  it("renders nothing when the variant is complete", async () => {
    asEmployee(true);
    const key = variantKey("4x3", null);
    await seedMedia(2000, 1500, { [key]: [640, 1280, 1920] });
    const result = await ensureVariantAction(PAGE_ID, { mediaId: MEDIA_ID, ratio: "4x3", crop: null });
    expect(result.ok).toBe(true);
    expect(calls("download")).toEqual([]);
    expect(calls("upload")).toEqual([]);
  });

  it("adds the favicon squares to square variants", async () => {
    asEmployee(true);
    await seedMedia(2000, 1500);
    const result = await ensureVariantAction(PAGE_ID, { mediaId: MEDIA_ID, ratio: "1x1", crop: null });
    expect(db.web_media![0]!.variants).toEqual({ [variantKey("1x1", null)]: [192, 512, 640, 1280] });
    expect(result.ok && result.data!.ref).toMatchObject({ widths: [192, 512, 640, 1280] });
  });

  it("also renders the 1200 px social width of 1.91x1 variants as a JPEG", async () => {
    asEmployee(true);
    const key = variantKey("1.91x1", null);
    await seedMedia(2560, 1707);
    const result = await ensureVariantAction(PAGE_ID, { mediaId: MEDIA_ID, ratio: "1.91x1", crop: null });
    expect(result.ok && result.data!.ref).toMatchObject({ widths: [640, 1200, 1280, 1920] });
    const jpeg = calls("upload").find((c) => c.args[0] === `${PAGE_ID}/${MEDIA_ID}/${key}-1200.jpg`);
    expect(jpeg?.args[1]).toMatchObject({ contentType: "image/jpeg" });
    const meta = await sharp(buckets["web-media"]!.get(`${PAGE_ID}/${MEDIA_ID}/${key}-1200.jpg`)!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1200, 628]);
    // The WebP of the same width stays for in-page use.
    expect(buckets["web-media"]!.has(`${PAGE_ID}/${MEDIA_ID}/${key}-1200.webp`)).toBe(true);
  });

  it("renders no JPEG for other ratios", async () => {
    asEmployee(true);
    await seedMedia(2560, 1707);
    await ensureVariantAction(PAGE_ID, { mediaId: MEDIA_ID, ratio: "16x9", crop: null });
    expect(calls("upload").map((c) => c.args[0]).filter((p) => String(p).endsWith(".jpg"))).toEqual([]);
  });

  it("refuses a crop narrower than 320 px of the source", async () => {
    asEmployee(true);
    await seedMedia(2000, 1500);
    const crop = { x: 0, y: 0, width: 0.15, height: 0.2 };
    const result = await ensureVariantAction(PAGE_ID, { mediaId: MEDIA_ID, ratio: "4x3", crop });
    expect(result).toEqual({ ok: false, message: "El encuadre es demasiado pequeño para esta imagen." });
    expect(calls("upload")).toEqual([]);
  });

  it("refuses media of another page", async () => {
    asEmployee(true);
    await seedMedia(2000, 1500, {}, { page_id: OTHER_PAGE });
    const result = await ensureVariantAction(PAGE_ID, { mediaId: MEDIA_ID, ratio: "4x3", crop: null });
    expect(result).toEqual({ ok: false, message: "La imagen no existe." });
  });

  it("refuses an invalid crop", async () => {
    asEmployee(true);
    const crop = { x: 0.9, y: 0, width: 0.5, height: 0.5 };
    const result = await ensureVariantAction(PAGE_ID, { mediaId: MEDIA_ID, ratio: "4x3", crop });
    expect(result.ok).toBe(false);
  });
});

describe("media resolvers", () => {
  it("signs every referenced width of the draft in one call and keeps demo images", async () => {
    const key = variantKey("4x3", null);
    const doc = documentWithHero(upload("4x3"));
    const resolve = await createDraftMediaResolver(PAGE_ID, doc);
    const signed = calls("createSignedUrls");
    expect(signed).toHaveLength(1);
    expect(signed[0]!.args[0]).toEqual([640, 1280, 1920].map((w) => `${PAGE_ID}/${MEDIA_ID}/${key}-${w}.webp`));
    expect(signed[0]!.args[1]).toBe(3600);
    const resolved = resolve(upload("4x3"), "desktop");
    expect(resolved?.srcSet).toBe(
      [640, 1280, 1920].map((w) => `https://signed.test/${PAGE_ID}/${MEDIA_ID}/${key}-${w}.webp?e=3600 ${w}w`).join(", "),
    );
    expect(resolved).toMatchObject({
      src: `https://signed.test/${PAGE_ID}/${MEDIA_ID}/${key}-1920.webp?e=3600`,
      width: 1920,
      height: 1440,
    });
    expect(adminFrom).not.toHaveBeenCalled();
    expect(resolve({ source: "demo", key: "services-hero" }, "desktop")).toEqual({ src: "/web-demo/services-hero.svg" });
    expect(resolve(upload("16x9"), "desktop")).toBeNull();
  });

  it("signs nothing when the draft has no uploads", async () => {
    await createDraftMediaResolver(PAGE_ID, demoDocument("services", "Acme"));
    expect(calls("createSignedUrls")).toEqual([]);
  });

  it("builds public URLs from the reference alone, only for its widths", () => {
    const key = variantKey("16x9", null);
    const resolved = publicMediaResolver(PAGE_ID)(upload("16x9", null, [640, 1280]), "desktop");
    const url = (w: number) => `https://public.test/web-public/${PAGE_ID}/${MEDIA_ID}/${key}-${w}.webp`;
    expect(resolved).toEqual({
      src: url(1280),
      srcSet: [640, 1280].map((w) => `${url(w)} ${w}w`).join(", "),
      width: 1280,
      height: 720,
    });
    expect(adminFrom).not.toHaveBeenCalled();
    expect(sessionFrom).not.toHaveBeenCalled();
  });
});

describe("publishWebPageAction with uploaded images", () => {
  it("renders a missing variant and copies exactly the reference's widths to web-public", async () => {
    asAdmin();
    const key = variantKey("4x3", null);
    // A 1000 px wide source only renders 640.
    await seedMedia(1000, 750);
    seedPage(documentWithHero(upload("4x3", null, [640])));
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result.ok).toBe(true);
    const variant = (w: number) => `${PAGE_ID}/${MEDIA_ID}/${key}-${w}.webp`;
    expect(db.web_media![0]!.variants).toEqual({ [key]: [640] });
    expect(calls("copy", "web-media").map((c) => [c.args[0], c.args[1], c.args[2]])).toEqual([
      [variant(640), variant(640), { destinationBucket: "web-public" }],
    ]);
    expect(rpc).toHaveBeenCalledWith("publish_web_page", { p_page_id: PAGE_ID, p_expected_version: 4 });
  });

  it("does not copy what web-public already has", async () => {
    asAdmin();
    const key = variantKey("4x3", null);
    await seedMedia(2000, 1500, { [key]: [640, 1280, 1920] });
    for (const w of [640, 1280, 1920]) {
      buckets["web-media"]!.set(`${PAGE_ID}/${MEDIA_ID}/${key}-${w}.webp`, Buffer.from("x"));
    }
    buckets["web-public"]!.set(`${PAGE_ID}/${MEDIA_ID}/${key}-640.webp`, Buffer.from("x"));
    seedPage(documentWithHero(upload("4x3")));
    expect((await publishWebPageAction(PAGE_ID, 4)).ok).toBe(true);
    expect(calls("copy").map((c) => c.args[1])).toEqual([
      `${PAGE_ID}/${MEDIA_ID}/${key}-1280.webp`,
      `${PAGE_ID}/${MEDIA_ID}/${key}-1920.webp`,
    ]);
    expect(calls("upload")).toEqual([]);
  });

  it("blocks a reference claiming widths that were never rendered", async () => {
    asAdmin();
    await seedMedia(1000, 750);
    seedPage(documentWithHero(upload("4x3", null, [640, 1280])));
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result).toEqual({ ok: false, message: PREPARE_MESSAGE });
    expect(calls("copy")).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("blocks the publish when a copy fails", async () => {
    asAdmin();
    await seedMedia(2000, 1500);
    seedPage(documentWithHero(upload("4x3")));
    failures.copy = true;
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result).toEqual({ ok: false, message: PREPARE_MESSAGE });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("copies every file, four at a time, including the social image JPEG", async () => {
    asAdmin();
    await seedMedia(2560, 1707);
    const hero = documentWithHero(upload("4x3"));
    const og = upload("1.91x1", null, [640, 1200, 1280, 1920]);
    seedPage({ ...hero, meta: { ...hero.meta, ogImage: { media: og, crop: null } } });
    expect((await publishWebPageAction(PAGE_ID, 4)).ok).toBe(true);
    const heroKey = variantKey("4x3", null);
    const ogKey = variantKey("1.91x1", null);
    const expected = [
      ...[640, 1280, 1920].map((w) => `${PAGE_ID}/${MEDIA_ID}/${heroKey}-${w}.webp`),
      ...[640, 1200, 1280, 1920].map((w) => `${PAGE_ID}/${MEDIA_ID}/${ogKey}-${w}.webp`),
      `${PAGE_ID}/${MEDIA_ID}/${ogKey}-1200.jpg`,
    ];
    expect(calls("copy").map((c) => c.args[1]).sort()).toEqual([...expected].sort());
    for (const path of expected) expect(buckets["web-public"]!.has(path)).toBe(true);
    expect(copyLoad.max).toBe(4);
  });

  it("copies no JPEG for a 1.91x1 image outside the social image", async () => {
    asAdmin();
    await seedMedia(2560, 1707);
    seedPage(documentWithHero(upload("4x3")));
    expect((await publishWebPageAction(PAGE_ID, 4)).ok).toBe(true);
    expect(calls("copy").map((c) => String(c.args[1])).filter((p) => p.endsWith(".jpg"))).toEqual([]);
  });

  it("blocks the publish when one of several concurrent copies fails", async () => {
    asAdmin();
    await seedMedia(2560, 1707);
    const hero = documentWithHero(upload("4x3"));
    const og = upload("1.91x1", null, [640, 1200, 1280, 1920]);
    seedPage({ ...hero, meta: { ...hero.meta, ogImage: { media: og, crop: null } } });
    failures.copyPath = `${PAGE_ID}/${MEDIA_ID}/${variantKey("1.91x1", null)}-1200.jpg`;
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result).toEqual({ ok: false, message: PREPARE_MESSAGE });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses an image that is not in the page's media", async () => {
    asAdmin();
    await seedMedia(2000, 1500, {}, { page_id: OTHER_PAGE });
    seedPage(documentWithHero(upload("4x3")));
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result.ok).toBe(false);
    expect("issues" in result && result.issues.map((i) => i.message)).toEqual([
      'La imagen de "Portada · Imagen" no está entre las imágenes de esta landing.',
    ]);
    expect(rpc).not.toHaveBeenCalled();
    expect(calls("copy")).toEqual([]);
  });

  it("blocks a reference whose variant cannot be rebuilt from the stored crop", async () => {
    asAdmin();
    await seedMedia(2000, 1500);
    seedPage(documentWithHero(upload("4x3", { x: 0, y: 0, width: 0.5, height: 0.5 }), null));
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result).toEqual({ ok: false, message: PREPARE_MESSAGE });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("changeDesignAction with uploaded images", () => {
  it("reframes images whose ratio differs from the new template's slot and clears their crop", async () => {
    asEmployee(true);
    await seedMedia(2000, 1500);
    const crop = { x: 0.1, y: 0.1, width: 0.5, height: 0.5 };
    const services = documentWithHero(upload("4x3", crop), crop);
    // Product heroes are 16x9: the 4x3 framing no longer fits the slot.
    const product = { ...demoDocument("product", "Reformas Primavera"), meta: services.meta };
    const doc: WebDocument = {
      ...product,
      sections: product.sections.map((s) =>
        s.type === "hero" ? { ...s, image: { media: upload("4x3", crop), alt: "Reforma", crop } } : s,
      ),
    };
    const result = await changeDesignAction(PAGE_ID, 4, { template: "product", palette: "natural_earth", document: doc });
    expect(result.ok).toBe(true);
    const saved = (rpc.mock.calls[0] as unknown as [string, { p_document: WebDocument }])[1].p_document;
    const hero = saved.sections.find((s) => s.type === "hero");
    expect(hero?.type === "hero" && hero.image).toEqual({ media: upload("16x9"), alt: "Reforma", crop: null });
    expect(db.web_media![0]!.variants).toEqual({ [variantKey("16x9", null)]: [640, 1280, 1920] });
    expect(result.ok && result.data?.document).toEqual(saved);
  });

  it("returns no document when nothing was reframed", async () => {
    asEmployee(true);
    const doc = documentWithHero(upload("4x3"));
    const result = await changeDesignAction(PAGE_ID, 4, { template: "services", palette: "natural_earth", document: doc });
    expect(result).toEqual({ ok: true, message: "Diseño actualizado", data: { version: 5 } });
  });
});

describe("saveDraftAction with uploaded images", () => {
  // A save that reaches the server after a template change with images still framed for the old template.
  const productWith4x3Hero = (): WebDocument => {
    const product = demoDocument("product", "Reformas Primavera");
    return {
      ...product,
      sections: product.sections.map((s) => (s.type === "hero" ? { ...s, image: { media: upload("4x3"), alt: "Reforma", crop: null } } : s)),
    };
  };

  it("stores a 4x3 image of a 16x9 slot reframed and returns the stored document", async () => {
    asEmployee(true);
    seedPage(productWith4x3Hero(), "product");
    await seedMedia(2000, 1500);
    const result = await saveDraftAction(PAGE_ID, 4, productWith4x3Hero());
    const saved = (rpc.mock.calls[0] as unknown as [string, { p_document: WebDocument }])[1].p_document;
    const hero = saved.sections.find((s) => s.type === "hero");
    expect(hero?.type === "hero" && hero.image).toEqual({ media: upload("16x9"), alt: "Reforma", crop: null });
    expect(result).toEqual({ ok: true, message: "Borrador guardado", data: { version: 5, document: saved } });
  });

  it("returns no document when every image fits its slot", async () => {
    asEmployee(true);
    seedPage(documentWithHero(upload("4x3")));
    await seedMedia(2000, 1500);
    const result = await saveDraftAction(PAGE_ID, 4, documentWithHero(upload("4x3")));
    expect(result).toEqual({ ok: true, message: "Borrador guardado", data: { version: 5 } });
    expect(calls("upload")).toEqual([]);
  });
});
