import { notFound } from "next/navigation";
import { Landing } from "@/components/web/landing";
import { getCompanyName, getWebPage } from "@/lib/services/web/pages";
import { webDocumentSchema } from "@/lib/web/document";
import { demoMediaResolver } from "@/lib/web/media";

// Current draft of a page, as shown by the CRM preview. Uploaded media arrive in phase 4.
export default async function DraftLandingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [page, companyName] = await Promise.all([getWebPage(id), getCompanyName()]);
  if (!page) notFound();
  return (
    <Landing
      document={webDocumentSchema.parse(page.draft_document)}
      template={page.template}
      palette={page.palette}
      resolveMedia={demoMediaResolver}
      // Web-only users cannot read company_settings (see getCompanyName); the public name keeps the consent text whole.
      companyName={companyName || page.public_name}
    />
  );
}
