import { madridTime } from "@/lib/ai/briefing-view";
import { formatDocumentDate, madridToday } from "@/lib/sales/status";
import { webDocumentSchema, type WebDocument } from "./document";
import { PAGE_CONFLICT_MESSAGE } from "./status";

// Revision history of a landing (spec 11): labels, restore normalization and dates. No I/O, safe on the client.

export type RevisionKind = "saved" | "published" | "restored";

export const REVISION_KIND_LABELS: Record<RevisionKind, string> = {
  saved: "Guardada",
  published: "Publicada",
  restored: "Restaurada",
};

const SEO_TITLE_MAX = 70;

/** A stored revision ready to become the draft again, or null when it no longer passes the document schema. SEO titles
 * from before the 70-character limit are truncated instead of making the whole revision unrestorable. */
export function normalizeRestoredDocument(document: unknown): WebDocument | null {
  const meta = (document as { meta?: { seoTitle?: unknown } } | null)?.meta;
  const seoTitle = meta?.seoTitle;
  const candidate =
    typeof seoTitle === "string" && seoTitle.length > SEO_TITLE_MAX
      ? { ...(document as object), meta: { ...meta, seoTitle: seoTitle.slice(0, SEO_TITLE_MAX) } }
      : document;
  const parsed = webDocumentSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/** dd/MM/yyyy HH:mm in Europe/Madrid. */
export function formatRevisionDate(iso: string): string {
  return `${formatDocumentDate(madridToday(new Date(iso)))} ${madridTime(iso)}`;
}

/** Version conflict naming who changed the page last: "a las HH:mm" today, "el dd/MM a las HH:mm" another day
 * (Europe/Madrid). Without a known author it is the generic conflict message. */
export function conflictMessage(change: { authorName: string; updatedAt: string } | null, now = new Date()): string {
  if (!change) return PAGE_CONFLICT_MESSAGE;
  const day = madridToday(new Date(change.updatedAt));
  const time = `a las ${madridTime(change.updatedAt)}`;
  const when = day === madridToday(now) ? time : `el ${formatDocumentDate(day).slice(0, 5)} ${time}`;
  return `${change.authorName} ha modificado esta landing ${when}. Recarga para ver los cambios.`;
}
