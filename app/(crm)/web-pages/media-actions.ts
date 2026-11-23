"use server";

import { z } from "zod";
import { actionFailure, validationFailure } from "@/lib/sales/errors";
import { isUuid } from "@/lib/sales/params";
import type { ActionResult } from "@/lib/sales/types";
import {
  createMediaUpload,
  ensureVariant,
  finalizeMediaUpload,
  getPageMedia,
  listPageMedia,
  type WebMediaItem,
} from "@/lib/services/web/media";
import { getWebPageTemplate } from "@/lib/services/web/pages";
import { cropSchema, type MediaRef } from "@/lib/web/document";
import { MAX_BYTES, SIZE_MESSAGE } from "@/lib/web/media/upload-rules";
import { isOriginalPath } from "@/lib/web/media/storage-paths";
import { isCropTooSmall, RATIO_VALUES, type Crop, type ImageRatio } from "@/lib/web/media/variants";
import { requireWebPermission } from "@/lib/web/permissions";

// Landing images: the browser uploads the original straight to Storage with a signed URL (no file through the
// function), then these actions check, normalise, frame and list it. Permission: canManageWeb.

const PAGE_NOT_FOUND_MESSAGE = "La landing no existe.";
const MEDIA_NOT_FOUND_MESSAGE = "La imagen no existe.";
const INVALID_UPLOAD_MESSAGE = "El archivo subido no es válido.";
const CROP_TOO_SMALL_MESSAGE = "El encuadre es demasiado pequeño para esta imagen.";

const uploadSchema = z.object({ size: z.number().int().positive() });

const variantSchema = z.object({
  mediaId: z.uuid(),
  ratio: z.enum(Object.keys(RATIO_VALUES) as [ImageRatio, ...ImageRatio[]]),
  crop: cropSchema.nullable(),
});

/** Signed upload URL for one original under `<pageId>/originals/`; files over 10 MB are refused first. */
export async function createMediaUploadAction(
  pageId: string,
  input: { size: number },
): Promise<ActionResult<{ path: string; token: string }>> {
  await requireWebPermission();
  const parsed = uploadSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  if (parsed.data.size > MAX_BYTES) return { ok: false, message: SIZE_MESSAGE };
  if (!isUuid(pageId)) return { ok: false, message: PAGE_NOT_FOUND_MESSAGE };
  try {
    if (!(await getWebPageTemplate(pageId))) return { ok: false, message: PAGE_NOT_FOUND_MESSAGE };
    return { ok: true, message: "Subida preparada", data: await createMediaUpload(pageId) };
  } catch (error) {
    return actionFailure(error, "No se pudo preparar la subida.");
  }
}

/** Checks and normalises an uploaded original into a media item of the page; the original is always deleted. */
export async function finalizeMediaUploadAction(
  pageId: string,
  input: { path: string; fileName: string },
): Promise<ActionResult<{ media: WebMediaItem }>> {
  const { user } = await requireWebPermission();
  // Never read a path the server did not issue for this page.
  if (!isUuid(pageId) || typeof input.path !== "string" || !isOriginalPath(pageId, input.path)) {
    return { ok: false, message: INVALID_UPLOAD_MESSAGE };
  }
  const fileName = typeof input.fileName === "string" ? input.fileName : "";
  try {
    const media = await finalizeMediaUpload(pageId, { path: input.path, fileName, userId: user.id });
    return { ok: true, message: "Imagen subida", data: { media } };
  } catch (error) {
    return actionFailure(error, "No se pudo subir la imagen.");
  }
}

/** The page's images, newest first, with signed thumbnails. */
export async function listPageMediaAction(pageId: string): Promise<ActionResult<{ items: WebMediaItem[] }>> {
  await requireWebPermission();
  if (!isUuid(pageId)) return { ok: false, message: PAGE_NOT_FOUND_MESSAGE };
  try {
    return { ok: true, message: "Imágenes cargadas", data: { items: await listPageMedia(pageId) } };
  } catch (error) {
    return actionFailure(error, "No se pudieron cargar las imágenes.");
  }
}

/** Renders the variant of an image for a slot ratio and crop (null = centred default) and returns its reference. */
export async function ensureVariantAction(
  pageId: string,
  input: { mediaId: string; ratio: ImageRatio; crop: Crop | null },
): Promise<ActionResult<{ ref: MediaRef }>> {
  await requireWebPermission();
  const parsed = variantSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  const { mediaId, ratio, crop } = parsed.data;
  if (!isUuid(pageId)) return { ok: false, message: MEDIA_NOT_FOUND_MESSAGE };
  try {
    const row = await getPageMedia(pageId, mediaId);
    if (!row) return { ok: false, message: MEDIA_NOT_FOUND_MESSAGE };
    if (crop && isCropTooSmall(ratio, row.width, row.height, crop)) {
      return { ok: false, message: CROP_TOO_SMALL_MESSAGE };
    }
    const { ref } = await ensureVariant(pageId, row, ratio, crop);
    return { ok: true, message: "Encuadre aplicado", data: { ref } };
  } catch (error) {
    return actionFailure(error, "No se pudo encuadrar la imagen.");
  }
}
