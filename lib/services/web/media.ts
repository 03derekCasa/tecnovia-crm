import "server-only";
import { randomUUID } from "node:crypto";
import { dbErrorMessage } from "@/lib/sales/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { webDocumentSchema, type MediaRef } from "@/lib/web/document";
import { documentUploadRefs } from "@/lib/web/media/document-images";
import { normaliseSource, renderThumbnail, renderVariant } from "@/lib/web/media/processing";
import {
  MEDIA_BUCKET,
  originalPath,
  socialImagePath,
  sourcePath,
  thumbnailPath,
  variantPath,
} from "@/lib/web/media/storage-paths";
import { renderedWidths, SOCIAL_WIDTH, variantKey, type Crop, type ImageRatio } from "@/lib/web/media/variants";

// Landing images: rows through the session client (RLS: can_manage_web), files through the service role, as the
// buckets have no storage policies (migration 0020).

/** Project rule: every production query has a time limit. Applies to each storage request. */
const STORAGE_TIMEOUT_MS = 15_000;
/** Lifetime of the signed URLs of the editor, the draft and the preview. */
export const SIGNED_URL_SECONDS = 3600;
// Variants are content-addressed (the key changes with the crop), so they never change once written.
const VARIANT_CACHE_SECONDS = "31536000";

export const STORAGE_ERROR_MESSAGE = "No se pudo acceder al almacenamiento de imágenes.";

export type WebMediaItem = {
  id: string;
  width: number;
  height: number;
  alt: string;
  originalName: string | null;
  /** Signed library thumbnail; "" when it could not be signed. */
  thumbnailUrl: string;
  /** Signed normalised source the editor frames; "" when it could not be signed. */
  sourceUrl: string;
};

/** Rendered widths per variant key. */
export type MediaVariants = Record<string, number[]>;

export type MediaRow = {
  id: string;
  page_id: string;
  width: number;
  height: number;
  alt: string;
  original_name: string | null;
  variants: MediaVariants;
  created_at: string;
};

const ROW_COLUMNS = "id, page_id, width, height, alt, original_name, variants, created_at";

/** Service-role storage client whose every request is aborted after STORAGE_TIMEOUT_MS. */
export const mediaStorage = () => createAdminClient({ timeoutMs: STORAGE_TIMEOUT_MS }).storage;

type Bucket = ReturnType<ReturnType<typeof mediaStorage>["from"]>;

/** Throws the Spanish storage message (keeping the cause) when a storage call failed. */
export function storageData<T>(result: { data: T | null; error: unknown }): T {
  if (result.error || result.data === null) throw new Error(STORAGE_ERROR_MESSAGE, { cause: result.error });
  return result.data;
}

async function download(bucket: Bucket, path: string): Promise<Buffer> {
  const blob = storageData(await bucket.download(path));
  return Buffer.from(await blob.arrayBuffer());
}

/** Best-effort cleanup: a leftover file is harmless, so its failure must not hide the original error. */
async function removeQuietly(bucket: Bucket, paths: string[]) {
  const { error } = await bucket.remove(paths).catch((cause: unknown) => ({ error: cause }));
  if (error) console.error("web media cleanup failed", paths, error);
}

async function signedUrls(paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const signed = storageData(await mediaStorage().from(MEDIA_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS));
  return new Map(signed.flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as const] : [])));
}

/** Items of the page's rows with their signed thumbnail and source (one signing call). */
async function toItems(pageId: string, rows: MediaRow[]): Promise<WebMediaItem[]> {
  const urls = await signedUrls(rows.flatMap((row) => [thumbnailPath(pageId, row.id), sourcePath(pageId, row.id)]));
  return rows.map((row) => ({
    id: row.id,
    width: row.width,
    height: row.height,
    alt: row.alt,
    originalName: row.original_name,
    thumbnailUrl: urls.get(thumbnailPath(pageId, row.id)) ?? "",
    sourceUrl: urls.get(sourcePath(pageId, row.id)) ?? "",
  }));
}

/** The page's media rows, newest first. */
export async function pageMediaRows(pageId: string): Promise<MediaRow[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("web_media")
    .select(ROW_COLUMNS)
    .eq("page_id", pageId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(dbErrorMessage(error));
  return (data ?? []) as MediaRow[];
}

/** The page's media rows when the draft references uploads; no query otherwise. */
export async function referencedMediaRows(pageId: string, document: unknown): Promise<MediaRow[]> {
  const parsed = webDocumentSchema.safeParse(document);
  if (!parsed.success || documentUploadRefs(parsed.data).length === 0) return [];
  return pageMediaRows(pageId);
}

export async function getPageMedia(pageId: string, mediaId: string): Promise<MediaRow | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("web_media")
    .select(ROW_COLUMNS)
    .eq("id", mediaId)
    .eq("page_id", pageId)
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return (data as MediaRow | null) ?? null;
}

/** Signed URL and token for the browser to upload one original straight to the private bucket. */
export async function createMediaUpload(pageId: string): Promise<{ path: string; token: string }> {
  const path = originalPath(pageId, randomUUID());
  const data = storageData(await mediaStorage().from(MEDIA_BUCKET).createSignedUploadUrl(path));
  return { path, token: data.token };
}

/**
 * Turns an uploaded original (already checked to be `<pageId>/originals/<uuid>`) into a media item: the real type is
 * read from the bytes, the source is normalised to WebP with a library thumbnail, and the original deleted, whatever
 * the outcome.
 */
export async function finalizeMediaUpload(
  pageId: string,
  input: { path: string; fileName: string; userId: string },
): Promise<WebMediaItem> {
  const bucket = mediaStorage().from(MEDIA_BUCKET);
  const mediaId = randomUUID();
  const source = sourcePath(pageId, mediaId);
  const thumbnail = thumbnailPath(pageId, mediaId);
  const stored: string[] = [];
  try {
    const normalised = await normaliseSource(await download(bucket, input.path));
    const thumbnailData = await renderThumbnail(normalised.data);
    for (const [path, data] of [
      [source, normalised.data],
      [thumbnail, thumbnailData],
    ] as const) {
      storageData(await bucket.upload(path, data, { contentType: "image/webp" }));
      stored.push(path);
    }
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("web_media")
      .insert({
        id: mediaId,
        page_id: pageId,
        storage_path: source,
        variants: {},
        mime: "image/webp",
        width: normalised.width,
        height: normalised.height,
        bytes: normalised.data.length,
        created_by: input.userId,
        alt: "",
        original_name: input.fileName.trim().slice(0, 200) || null,
      })
      .select(ROW_COLUMNS)
      .single();
    if (error) throw new Error(dbErrorMessage(error));
    const [item] = await toItems(pageId, [data as MediaRow]);
    return item!;
  } catch (error) {
    if (stored.length > 0) await removeQuietly(bucket, stored);
    throw error;
  } finally {
    await removeQuietly(bucket, [input.path]);
  }
}

/** The page's media, newest first, with signed URLs of their thumbnails and sources. */
export async function listPageMedia(pageId: string): Promise<WebMediaItem[]> {
  return toItems(pageId, await pageMediaRows(pageId));
}

/**
 * Renders the widths of the variant (ratio + crop) the row does not have yet and records them. Returns the
 * reference to store in the document, carrying the widths that exist, and the updated row.
 */
export async function ensureVariant(
  pageId: string,
  row: MediaRow,
  ratio: ImageRatio,
  crop: Crop | null,
): Promise<{ ref: Extract<MediaRef, { source: "upload" }>; row: MediaRow }> {
  const key = variantKey(ratio, crop);
  const existing = row.variants[key] ?? [];
  const widths = renderedWidths(ratio, row.width, row.height, crop);
  const ref = { source: "upload" as const, id: row.id, variant: key, widths };
  const missing = widths.filter((width) => !existing.includes(width));
  if (missing.length === 0) return { ref, row };

  const bucket = mediaStorage().from(MEDIA_BUCKET);
  const source = await download(bucket, sourcePath(pageId, row.id));
  const store = async (path: string, data: Buffer, contentType: string) =>
    storageData(await bucket.upload(path, data, { contentType, cacheControl: VARIANT_CACHE_SECONDS, upsert: true }));
  // One width at a time keeps a single decoded image in memory.
  for (const width of missing) {
    await store(variantPath(pageId, row.id, key, width), await renderVariant(source, ratio, crop, width), "image/webp");
    // The Open Graph image also gets a JPEG, written before the width is recorded so one never exists without the other.
    if (ratio === "1.91x1" && width === SOCIAL_WIDTH) {
      await store(socialImagePath(pageId, row.id, key), await renderVariant(source, ratio, crop, width, "jpeg"), "image/jpeg");
    }
  }
  const variants = { ...row.variants, [key]: [...new Set([...existing, ...widths])].sort((a, b) => a - b) };
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.from("web_media").update({ variants }).eq("id", row.id).eq("page_id", pageId);
  if (error) throw new Error(dbErrorMessage(error));
  return { ref, row: { ...row, variants } };
}
