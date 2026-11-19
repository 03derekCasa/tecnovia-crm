export type WebPageStatus = "draft" | "published" | "unpublished" | "archived";

/** StatusBadge style key and Spanish label of each page status. */
export const WEB_PAGE_STATUS_BADGES: Record<WebPageStatus, { status: string; label: string }> = {
  draft: { status: "DRAFT", label: "Borrador" },
  published: { status: "PUBLISHED", label: "Publicada" },
  unpublished: { status: "INACTIVE", label: "Despublicada" },
  archived: { status: "INACTIVE", label: "Archivada" },
};

/** Raised by the versioned draft RPCs (migrations 0018 and 0019) when expectedVersion is stale. The editor compares
 * save failures with it, so it lives outside the server-only page service. */
export const PAGE_CONFLICT_MESSAGE = "Otra persona ha modificado esta landing. Recarga para ver los cambios.";
