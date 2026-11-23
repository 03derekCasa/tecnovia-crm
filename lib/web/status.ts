export type WebPageStatus = "draft" | "published" | "unpublished" | "archived";

/** StatusBadge style key and Spanish label of each page status. */
export const WEB_PAGE_STATUS_BADGES: Record<WebPageStatus, { status: string; label: string }> = {
  draft: { status: "DRAFT", label: "Borrador" },
  published: { status: "PUBLISHED", label: "Publicada" },
  unpublished: { status: "INACTIVE", label: "Despublicada" },
  archived: { status: "INACTIVE", label: "Archivada" },
};

/** Text the versioned draft RPCs (migrations 0018, 0019 and 0022) raise when expectedVersion is stale; the actions
 * match it to flag `conflict: true`, which is what the editor checks. It is also the conflict message when the last
 * editor cannot be named. Kept outside the server-only page service so client code can import it. */
export const PAGE_CONFLICT_MESSAGE = "Otra persona ha modificado esta landing. Recarga para ver los cambios.";

/** Result of the web page actions: like the sales ActionResult, but a failure can flag a version conflict. Its message
 * then names who changed the page last, and the editor stops saving until it reloads. */
export type WebActionResult<T = undefined> =
  | { ok: true; message: string; data?: T }
  | { ok: false; message: string; fieldErrors?: Record<string, string>; conflict?: true };
