"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { actionFailure, validationFailure } from "@/lib/sales/errors";
import type { ActionResult } from "@/lib/sales/types";
import {
  changeWebPageDesign,
  createWebPage,
  createWebPagePreviewToken,
  getWebPage,
  getWebPageLastChange,
  getWebPageRevision,
  getWebPageTemplate,
  publishWebPage,
  restoreWebPageRevision,
  rollbackWebPagePublish,
  saveWebPageDraft,
  saveWebPageRevision,
  SLUG_LOCKED_MESSAGE,
  SLUG_TAKEN_MESSAGE,
  unpublishWebPage,
  updateWebPageSettings,
} from "@/lib/services/web/pages";
import { referencedMediaRows } from "@/lib/services/web/media";
import { adaptImagesToTemplate, prepareImagesForPublish } from "@/lib/services/web/media-publish";
import {
  createWebPageSchema,
  webPageDesignSchema,
  webPageSettingsSchema,
  type CreateWebPageInput,
} from "@/lib/validations/web";
import { webDocumentSchema, type WebDocument } from "@/lib/web/document";
import { documentIssueMessage } from "@/lib/web/editor/fields";
import { conflictMessage, normalizeRestoredDocument } from "@/lib/web/history";
import type { PaletteKey } from "@/lib/web/palettes";
import { requireWebPermission } from "@/lib/web/permissions";
import { checkForPublish, type PublishIssue } from "@/lib/web/publish-checks";
import { previewPageUrl } from "@/lib/web/site-url";
import { PAGE_CONFLICT_MESSAGE, type WebActionResult } from "@/lib/web/status";
import { checkSections, type TemplateKey } from "@/lib/web/templates";

const PAGE_NOT_FOUND_MESSAGE = "La landing no existe.";
/** Same text as the restore RPC (migration 0022) raises for a revision of another page. */
const REVISION_NOT_OF_PAGE_MESSAGE = "La versión no pertenece a esta landing.";
const REVISION_INVALID_MESSAGE = "Esta versión no se puede restaurar porque su contenido ya no es válido.";
const PREVIOUS_PUBLISHED_INVALID_MESSAGE = "La versión publicada anterior no es válida y no se puede volver a ella.";

/** Publish refusal carrying the blocking issues, so the editor can point at the offending sections. */
export type PublishWebPageResult =
  | WebActionResult<{ issues: PublishIssue[] }>
  | { ok: false; message: string; issues: PublishIssue[] };

/** Version conflict naming the last editor; the generic message when they cannot be read. */
async function conflictFailure(id: string) {
  const change = await getWebPageLastChange(id).catch(() => null);
  return { ok: false as const, message: conflictMessage(change), conflict: true as const };
}

const isConflict = (error: unknown) => error instanceof Error && error.message === PAGE_CONFLICT_MESSAGE;

/** A version conflict raised by an RPC becomes conflictFailure; any other error keeps its message. */
function webFailure(id: string, error: unknown, fallback: string) {
  return isConflict(error) ? conflictFailure(id) : actionFailure(error, fallback);
}

/** Slug errors belong to the slug field; anything else (permission) is a form-level message. */
function slugAwareFailure(error: unknown, fallback: string) {
  if (error instanceof Error && (error.message === SLUG_TAKEN_MESSAGE || error.message === SLUG_LOCKED_MESSAGE)) {
    return { ok: false as const, message: error.message, fieldErrors: { slug: error.message } };
  }
  return actionFailure(error, fallback);
}

/** Parses an editor document; on failure the first issue becomes a Spanish message naming section and field. */
function parseDocument(template: TemplateKey, document: unknown) {
  const parsed = webDocumentSchema.safeParse(document);
  if (parsed.success) return { ok: true as const, data: parsed.data };
  return { ok: false as const, message: documentIssueMessage(template, document, parsed.error.issues[0]) };
}

/** Uploaded images framed for a ratio other than their slot's in `template` get the slot's default framing (see
 * adaptImagesToTemplate). The editor gets the document back only when that changed it, to adopt the new references. */
async function frameImages(id: string, document: WebDocument, template: TemplateKey) {
  const framed = await adaptImagesToTemplate(id, document, template);
  return { framed, changed: framed === document ? {} : { document: framed } };
}

/** The CRM list and detail plus, for public changes, the landing and the sitemap. */
function revalidateWebPage(id: string, slug?: string) {
  revalidatePath("/web-pages");
  revalidatePath(`/web-pages/${id}`);
  if (slug) {
    revalidatePath(`/p/${slug}`);
    revalidatePath("/sitemap.xml");
  }
}

export async function createWebPageAction(input: CreateWebPageInput): Promise<ActionResult<{ id: string }>> {
  await requireWebPermission();
  const parsed = createWebPageSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const id = await createWebPage(parsed.data);
    revalidatePath("/web-pages");
    return { ok: true, message: "Borrador creado", data: { id } };
  } catch (error) {
    return slugAwareFailure(error, "No se pudo crear la landing.");
  }
}

export async function updateWebPageSettingsAction(
  id: string,
  expectedVersion: number,
  input: { meta: unknown; slug: string },
): Promise<WebActionResult<{ version: number }>> {
  await requireWebPermission();
  const parsed = webPageSettingsSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const version = await updateWebPageSettings(id, expectedVersion, parsed.data);
    revalidateWebPage(id);
    return { ok: true, message: "Ajustes guardados", data: { version } };
  } catch (error) {
    if (isConflict(error)) return conflictFailure(id);
    return slugAwareFailure(error, "No se pudieron guardar los ajustes.");
  }
}

/** Autosave and manual save of the editor draft. Only the detail page is revalidated: the editor keeps its state.
 * Images still framed for another template are reframed here too, whatever order the editor's saves arrive in. */
export async function saveDraftAction(
  id: string,
  expectedVersion: number,
  document: unknown,
): Promise<WebActionResult<{ version: number; document?: WebDocument }>> {
  await requireWebPermission();
  try {
    const template = await getWebPageTemplate(id);
    if (!template) return { ok: false, message: PAGE_NOT_FOUND_MESSAGE };
    const parsed = parseDocument(template, document);
    if (!parsed.ok) return parsed;
    const [issue] = checkSections(template, parsed.data);
    if (issue) return { ok: false, message: issue };
    const { framed, changed } = await frameImages(id, parsed.data, template);
    const version = await saveWebPageDraft(id, expectedVersion, framed);
    revalidatePath(`/web-pages/${id}`);
    return { ok: true, message: "Borrador guardado", data: { version, ...changed } };
  } catch (error) {
    return webFailure(id, error, "No se pudo guardar el borrador.");
  }
}

/** Template and palette change with the draft already adapted to them (lib/web/editor/template-switch.ts). Uploaded
 * images framed for another ratio are reframed for the template's slots; the document is returned when that changed
 * it. */
export async function changeDesignAction(
  id: string,
  expectedVersion: number,
  input: { template: TemplateKey; palette: PaletteKey; document: unknown },
): Promise<WebActionResult<{ version: number; document?: WebDocument }>> {
  await requireWebPermission();
  const design = webPageDesignSchema.safeParse({ template: input.template, palette: input.palette });
  if (!design.success) return validationFailure(design.error);
  const parsed = parseDocument(design.data.template, input.document);
  if (!parsed.ok) return parsed;
  const [issue] = checkSections(design.data.template, parsed.data);
  if (issue) return { ok: false, message: issue };
  try {
    const { framed, changed } = await frameImages(id, parsed.data, design.data.template);
    const version = await changeWebPageDesign(id, expectedVersion, { ...design.data, document: framed });
    revalidateWebPage(id);
    return { ok: true, message: "Diseño actualizado", data: { version, ...changed } };
  } catch (error) {
    return webFailure(id, error, "No se pudo cambiar el diseño.");
  }
}

/** Creates (or rotates) the private preview link of the current draft. */
export async function createPreviewLinkAction(id: string): Promise<ActionResult<{ url: string }>> {
  await requireWebPermission();
  try {
    const token = await createWebPagePreviewToken(id);
    const host = (await headers()).get("host") ?? undefined;
    revalidatePath(`/web-pages/${id}`);
    return { ok: true, message: "Enlace de vista previa creado", data: { url: previewPageUrl(token, host) } };
  } catch (error) {
    return actionFailure(error, "No se pudo crear el enlace de vista previa.");
  }
}

/** Refuses with the blocking issues when the draft has any; on success returns the remaining warnings. Uploaded
 * images are copied to the public bucket before the snapshot is published. */
export async function publishWebPageAction(id: string, expectedVersion: number): Promise<PublishWebPageResult> {
  await requireWebPermission("canPublish");
  try {
    const page = await getWebPage(id);
    if (!page) return { ok: false, message: PAGE_NOT_FOUND_MESSAGE };
    // Check the draft the user validated, not a newer one saved meanwhile (the RPC enforces it again).
    if (page.draftVersion !== expectedVersion) return conflictFailure(id);
    const media = await referencedMediaRows(id, page.draft_document);
    const issues = checkForPublish({
      document: page.draft_document,
      template: page.template,
      slug: page.slug,
      mediaIds: media.map((row) => row.id),
    });
    const errors = issues.filter((issue) => issue.level === "error");
    if (errors.length > 0) return { ok: false, message: "Corrige los errores antes de publicar.", issues: errors };
    // The checks parsed the document, so it is valid here.
    await prepareImagesForPublish(id, webDocumentSchema.parse(page.draft_document), page.template, media);
    await publishWebPage(id, expectedVersion);
    revalidateWebPage(id, page.slug);
    return { ok: true, message: "Landing publicada", data: { issues } };
  } catch (error) {
    return webFailure(id, error, "No se pudo publicar la landing.");
  }
}

export async function unpublishWebPageAction(id: string): Promise<ActionResult> {
  await requireWebPermission("canPublish");
  try {
    const page = await getWebPage(id);
    if (!page) return { ok: false, message: PAGE_NOT_FOUND_MESSAGE };
    await unpublishWebPage(id);
    revalidateWebPage(id, page.slug);
    return { ok: true, message: "Landing despublicada" };
  } catch (error) {
    return actionFailure(error, "No se pudo despublicar la landing.");
  }
}

/** Snapshots the draft the editor is looking at as a `saved` revision; the draft itself does not change. */
export async function saveRevisionAction(
  id: string,
  expectedVersion: number,
): Promise<WebActionResult<{ revisionId: string }>> {
  await requireWebPermission();
  try {
    const revisionId = await saveWebPageRevision(id, expectedVersion);
    revalidatePath(`/web-pages/${id}`);
    return { ok: true, message: "Versión guardada", data: { revisionId } };
  } catch (error) {
    return webFailure(id, error, "No se pudo guardar la versión.");
  }
}

/** Replaces the draft with a revision (its template and palette too); the RPC keeps the current draft in the history.
 * The document is normalized and its uploaded images reframed for the revision template, as saveDraftAction does. */
export async function restoreRevisionAction(
  id: string,
  revisionId: string,
  expectedVersion: number,
): Promise<WebActionResult<{ version: number }>> {
  await requireWebPermission("canPublish");
  try {
    const revision = await getWebPageRevision(revisionId);
    if (!revision || revision.pageId !== id) return { ok: false, message: REVISION_NOT_OF_PAGE_MESSAGE };
    const document = normalizeRestoredDocument(revision.document);
    // A draft the editor could not save again is not restored either.
    if (!document || checkSections(revision.template, document).length > 0) {
      return { ok: false, message: REVISION_INVALID_MESSAGE };
    }
    const framed = await adaptImagesToTemplate(id, document, revision.template);
    const version = await restoreWebPageRevision(id, revisionId, expectedVersion, framed);
    revalidateWebPage(id);
    return { ok: true, message: "Versión restaurada en el borrador", data: { version } };
  } catch (error) {
    return webFailure(id, error, "No se pudo restaurar la versión.");
  }
}

/** Shows the previous published revision on the public page again. */
export async function rollbackPublishAction(id: string): Promise<ActionResult> {
  await requireWebPermission("canPublish");
  try {
    const page = await getWebPage(id);
    if (!page) return { ok: false, message: PAGE_NOT_FOUND_MESSAGE };
    // The public page 404s on a document that fails the schema, so never roll back to one. Without a previous
    // revision the RPC raises its own message.
    if (page.previousPublishedRevisionId) {
      const previous = await getWebPageRevision(page.previousPublishedRevisionId);
      if (!previous || previous.pageId !== id || !webDocumentSchema.safeParse(previous.document).success) {
        return { ok: false, message: PREVIOUS_PUBLISHED_INVALID_MESSAGE };
      }
    }
    await rollbackWebPagePublish(id);
    revalidateWebPage(id, page.slug);
    return { ok: true, message: "Landing devuelta a la versión publicada anterior" };
  } catch (error) {
    return actionFailure(error, "No se pudo volver a la versión publicada anterior.");
  }
}
