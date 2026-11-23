import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Landing } from "@/components/web/landing";
import { createDraftMediaResolver } from "@/lib/services/web/media-resolvers";
import { getCompanyName, getWebPageRevision } from "@/lib/services/web/pages";
import { normalizeRestoredDocument } from "@/lib/web/history";

export const metadata: Metadata = { title: { absolute: "Versión anterior" }, description: null, robots: { index: false, follow: false } };

// A stored revision of a page, as the history page shows it, with uploaded images through signed URLs. Published
// revisions keep the company name they went out with; the others take the current one.
export default async function RevisionLandingPage({ params }: { params: Promise<{ revisionId: string }> }) {
  const { revisionId } = await params;
  const revision = await getWebPageRevision(revisionId);
  if (!revision) notFound();
  const document = normalizeRestoredDocument(revision.document);
  if (!document) notFound();
  return (
    <Landing
      document={document}
      template={revision.template}
      palette={revision.palette}
      resolveMedia={await createDraftMediaResolver(revision.pageId, document)}
      companyName={revision.companyName ?? (await getCompanyName())}
    />
  );
}
