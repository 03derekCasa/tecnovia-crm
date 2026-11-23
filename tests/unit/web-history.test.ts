import { describe, expect, it } from "vitest";
import { demoDocument } from "@/lib/web/demo-content";
import {
  conflictMessage,
  formatRevisionDate,
  normalizeRestoredDocument,
  REVISION_KIND_LABELS,
} from "@/lib/web/history";
import { PAGE_CONFLICT_MESSAGE } from "@/lib/web/status";

const meta = {
  seoTitle: "Reformas Primavera",
  seoDescription: "Reformas integrales en primavera",
  ogImage: { media: null, crop: null },
  favicon: { media: null, crop: null },
  privacyUrl: "https://example.com/privacidad",
};
const documentWith = (seoTitle: string) => ({ ...demoDocument("services", "Reformas Primavera"), meta: { ...meta, seoTitle } });

describe("REVISION_KIND_LABELS", () => {
  it("names every revision kind in Spanish", () => {
    expect(REVISION_KIND_LABELS).toEqual({ saved: "Guardada", published: "Publicada", restored: "Restaurada" });
  });
});

describe("normalizeRestoredDocument", () => {
  it("truncates an SEO title longer than 70 characters and returns the valid document", () => {
    const result = normalizeRestoredDocument(documentWith("a".repeat(80)));
    expect(result?.meta.seoTitle).toBe("a".repeat(70));
  });

  it("keeps a valid document as it is", () => {
    const document = documentWith("Reformas Primavera");
    expect(normalizeRestoredDocument(document)).toEqual(document);
  });

  it("returns null for a document that no longer passes the schema", () => {
    expect(normalizeRestoredDocument({ schemaVersion: 2, meta, sections: [] })).toBeNull();
    expect(normalizeRestoredDocument(null)).toBeNull();
    expect(normalizeRestoredDocument("not a document")).toBeNull();
  });
});

describe("formatRevisionDate", () => {
  it("formats as dd/MM/yyyy HH:mm in Europe/Madrid", () => {
    expect(formatRevisionDate("2026-11-23T09:05:00Z")).toBe("23/11/2026 10:05");
    // Summer time (UTC+2) moves the day forward.
    expect(formatRevisionDate("2026-07-01T22:30:00Z")).toBe("02/07/2026 00:30");
  });
});

describe("conflictMessage", () => {
  const now = new Date("2026-11-23T15:00:00Z");

  it("names the author and the time when the change was today", () => {
    expect(conflictMessage({ authorName: "Ana López", updatedAt: "2026-11-23T09:05:00Z" }, now)).toBe(
      "Ana López ha modificado esta landing a las 10:05. Recarga para ver los cambios.",
    );
  });

  it("adds the day when the change was another day", () => {
    expect(conflictMessage({ authorName: "Ana López", updatedAt: "2026-11-20T17:45:00Z" }, now)).toBe(
      "Ana López ha modificado esta landing el 20/11 a las 18:45. Recarga para ver los cambios.",
    );
  });

  it("uses the Madrid day, not the UTC one", () => {
    // 23:30 UTC on the 22nd is already the 23rd in Madrid.
    expect(conflictMessage({ authorName: "Luis", updatedAt: "2026-11-22T23:30:00Z" }, now)).toBe(
      "Luis ha modificado esta landing a las 00:30. Recarga para ver los cambios.",
    );
  });

  it("falls back to the generic message when the author is unknown", () => {
    expect(conflictMessage(null, now)).toBe(PAGE_CONFLICT_MESSAGE);
  });
});
