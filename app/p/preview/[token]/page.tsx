import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Landing } from "@/components/web/landing";
import { createDraftMediaResolver } from "@/lib/services/web/media-resolvers";
import { getPreviewPage } from "@/lib/services/web/public";

type Props = { params: Promise<{ token: string }> };

const NOINDEX = { index: false, follow: false };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const page = await getPreviewPage(token);
  return {
    title: { absolute: page ? `Vista previa · ${page.title}` : "Vista previa" },
    description: null,
    robots: NOINDEX,
  };
}

// Private link to the current draft: the token is the only credential, no CRM shell.
export default async function PreviewLandingPage({ params }: Props) {
  const { token } = await params;
  const page = await getPreviewPage(token);
  if (!page) notFound();
  return (
    <>
      <Landing
        document={page.document}
        template={page.template}
        palette={page.palette}
        resolveMedia={await createDraftMediaResolver(page.pageId, page.document)}
        companyName={page.companyName}
        form={{ kind: "preview" }}
      />
      <p
        role="status"
        className="fixed bottom-3 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-4 py-1.5 text-xs font-medium text-white shadow-lg"
      >
        Vista previa del borrador
      </p>
    </>
  );
}
