import { notFound } from "next/navigation";
import { Landing } from "@/components/web/landing";
import { createDraftMediaResolver } from "@/lib/services/web/media-resolvers";
import { getCompanyName, getWebPage } from "@/lib/services/web/pages";
import { webDocumentSchema } from "@/lib/web/document";

// Current draft of a page, as shown by the CRM preview, with uploaded images through signed URLs.
export default async function DraftLandingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [page, companyName] = await Promise.all([getWebPage(id), getCompanyName()]);
  if (!page) notFound();
  const document = webDocumentSchema.parse(page.draft_document);
  return (
    <Landing
      document={document}
      template={page.template}
      palette={page.palette}
      resolveMedia={await createDraftMediaResolver(page.id, document)}
      companyName={companyName}
    />
  );
}
