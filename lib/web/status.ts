export type WebPageStatus = "draft" | "published" | "unpublished" | "archived";

/** StatusBadge style key and Spanish label of each page status. */
export const WEB_PAGE_STATUS_BADGES: Record<WebPageStatus, { status: string; label: string }> = {
  draft: { status: "DRAFT", label: "Borrador" },
  published: { status: "PUBLISHED", label: "Publicada" },
  unpublished: { status: "INACTIVE", label: "Despublicada" },
  archived: { status: "INACTIVE", label: "Archivada" },
};
