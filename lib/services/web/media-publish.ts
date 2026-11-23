import "server-only";
import type { MediaRef, WebDocument } from "@/lib/web/document";
import { mapImageSlots, uploadSlots } from "@/lib/web/media/document-images";
import { MediaError } from "@/lib/web/media/processing";
import { MEDIA_BUCKET, mediaFolder, PUBLIC_BUCKET, socialImagePath, variantPath } from "@/lib/web/media/storage-paths";
import { SOCIAL_WIDTH, variantKey, variantRatio, type ImageRatio } from "@/lib/web/media/variants";
import type { TemplateKey } from "@/lib/web/templates";
import { timedStorage } from "@/lib/services/storage";
import { ensureVariant, pageMediaRows, storageData, type MediaRow } from "./media";

export const PREPARE_MESSAGE = "No se pudieron preparar las imágenes para publicar.";

/** Storage copies running at once while publishing. */
const COPY_CONCURRENCY = 4;

/** Runs `task` over `items` with at most `limit` running at once; rejects with the first failure, after which no
 * new item starts. */
async function forEachConcurrently<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      try {
        await task(items[next++]!);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * Makes every uploaded image the published page shows available in web-public: renders variants that were never
 * generated, checks every width the reference lists exists, then copies exactly those files that web-public does not
 * have yet (plus the JPEG of the Open Graph image), four at a time. `rows` are the page's media (checkForPublish has already refused references to anything else). Throws
 * PREPARE_MESSAGE.
 */
export async function prepareImagesForPublish(
  pageId: string,
  document: WebDocument,
  template: TemplateKey,
  rows: MediaRow[],
): Promise<void> {
  const slots = uploadSlots(document, template, { visibleOnly: true });
  if (slots.length === 0) return;
  try {
    const byId = new Map(rows.map((row) => [row.id, row]));
    // Files to publish, grouped by media folder.
    const files = new Map<string, Set<string>>();
    for (const { media, crop } of slots) {
      let row = byId.get(media.id);
      const ratio = variantRatio(media.variant);
      if (!row || !ratio) throw new Error(`unknown media ${media.id}`);
      const hasWidths = (r: MediaRow) => media.widths.every((w) => r.variants[media.variant]?.includes(w));
      if (!hasWidths(row)) {
        // Rebuild the variant from the crop stored next to the reference (or the default crop it may name).
        const rebuilt = [crop, null].find((c) => variantKey(ratio, c) === media.variant);
        if (rebuilt === undefined) throw new Error(`variant ${media.variant} does not match its crop`);
        row = (await ensureVariant(pageId, row, ratio, rebuilt)).row;
        byId.set(row.id, row);
        if (!hasWidths(row)) throw new Error(`variant ${media.variant} has no width ${media.widths.join(",")}`);
      }
      const paths = files.get(media.id) ?? new Set<string>();
      for (const width of media.widths) paths.add(variantPath(pageId, media.id, media.variant, width));
      files.set(media.id, paths);
    }
    // The 1200 px width of the social image was rendered with its JPEG, which is what og:image points at.
    const og = document.meta.ogImage.media;
    if (og?.source === "upload" && variantRatio(og.variant) === "1.91x1" && og.widths.includes(SOCIAL_WIDTH)) {
      files.get(og.id)!.add(socialImagePath(pageId, og.id, og.variant));
    }

    const storage = timedStorage();
    const publicBucket = storage.from(PUBLIC_BUCKET);
    const privateBucket = storage.from(MEDIA_BUCKET);
    const missing: string[] = [];
    for (const [mediaId, paths] of files) {
      const folder = mediaFolder(pageId, mediaId);
      const listed = storageData(await publicBucket.list(folder, { limit: 1000 }));
      const present = new Set(listed.map((file) => `${folder}/${file.name}`));
      missing.push(...[...paths].filter((path) => !present.has(path)));
    }
    await forEachConcurrently(missing, COPY_CONCURRENCY, async (path) => {
      storageData(await privateBucket.copy(path, path, { destinationBucket: PUBLIC_BUCKET }));
    });
  } catch (cause) {
    throw new MediaError(PREPARE_MESSAGE, { cause });
  }
}

/**
 * Template change: every uploaded image framed with a ratio other than its slot's in `template` gets the default
 * crop variant for the slot ratio, and its stored crop is cleared. References to media the page does not have are
 * left for the publish checks to report.
 */
export async function adaptImagesToTemplate(
  pageId: string,
  document: WebDocument,
  template: TemplateKey,
): Promise<WebDocument> {
  const mismatched = uploadSlots(document, template).filter((slot) => variantRatio(slot.media.variant) !== slot.ratio);
  if (mismatched.length === 0) return document;

  const byId = new Map((await pageMediaRows(pageId)).map((row) => [row.id, row]));
  const refs = new Map<string, MediaRef>();
  const refKey = (id: string, ratio: ImageRatio) => `${id}|${ratio}`;
  for (const { media, ratio } of mismatched) {
    const row = byId.get(media.id);
    if (!row || refs.has(refKey(media.id, ratio))) continue;
    const ensured = await ensureVariant(pageId, row, ratio, null);
    byId.set(row.id, ensured.row);
    refs.set(refKey(media.id, ratio), ensured.ref);
  }

  return mapImageSlots(document, template, (slot) => {
    if (slot.media?.source !== "upload" || variantRatio(slot.media.variant) === slot.ratio) return undefined;
    const ref = refs.get(refKey(slot.media.id, slot.ratio));
    return ref ? { media: ref, crop: null } : undefined;
  });
}
