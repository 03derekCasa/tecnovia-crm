import "server-only";
import type { MediaRef, WebDocument } from "@/lib/web/document";
import { mapImageSlots, uploadSlots } from "@/lib/web/media/document-images";
import { MediaError } from "@/lib/web/media/processing";
import { MEDIA_BUCKET, mediaFolder, PUBLIC_BUCKET, variantPath } from "@/lib/web/media/storage-paths";
import { publicWidths, variantKey, variantRatio, type ImageRatio } from "@/lib/web/media/variants";
import type { TemplateKey } from "@/lib/web/templates";
import { ensureVariant, mediaStorage, pageMediaRows, storageData, type MediaRow } from "./media";

export const PREPARE_MESSAGE = "No se pudieron preparar las imágenes para publicar.";

/**
 * Makes every uploaded image the published page shows available in web-public: renders variants that were never
 * generated, then copies each public width (publicWidths) that web-public does not have yet. `rows` are the
 * page's media (checkForPublish has already refused references to anything else). Throws PREPARE_MESSAGE.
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
    const needed = new Map<string, Set<string>>();
    for (const { media, crop } of slots) {
      let row = byId.get(media.id);
      const ratio = variantRatio(media.variant);
      if (!row || !ratio) throw new Error(`unknown media ${media.id}`);
      if (!row.variants[media.variant]) {
        // Rebuild the variant from the crop stored next to the reference (or the default crop it may name).
        const rebuilt = [crop, null].find((c) => variantKey(ratio, c) === media.variant);
        if (rebuilt === undefined) throw new Error(`variant ${media.variant} does not match its crop`);
        row = (await ensureVariant(pageId, row, ratio, rebuilt)).row;
        byId.set(row.id, row);
      }
      needed.set(media.id, (needed.get(media.id) ?? new Set()).add(media.variant));
    }

    const storage = mediaStorage();
    const publicBucket = storage.from(PUBLIC_BUCKET);
    const privateBucket = storage.from(MEDIA_BUCKET);
    for (const [mediaId, variants] of needed) {
      const folder = mediaFolder(pageId, mediaId);
      const listed = storageData(await publicBucket.list(folder, { limit: 1000 }));
      const present = new Set(listed.map((file) => `${folder}/${file.name}`));
      for (const variant of variants) {
        const rendered = byId.get(mediaId)!.variants[variant]!;
        const largest = Math.max(...rendered);
        for (const width of publicWidths(variantRatio(variant) as ImageRatio)) {
          const target = variantPath(pageId, mediaId, variant, width);
          if (present.has(target)) continue;
          // Widths larger than the crop were not rendered: the largest rendered width stands in for them.
          const from = variantPath(pageId, mediaId, variant, rendered.includes(width) ? width : largest);
          storageData(await privateBucket.copy(from, target, { destinationBucket: PUBLIC_BUCKET }));
        }
      }
    }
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
