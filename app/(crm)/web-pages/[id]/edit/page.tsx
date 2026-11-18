import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { Card } from "@/components/ui/card";
import { getWebPage } from "@/lib/services/web/pages";
import { webDocumentSchema } from "@/lib/web/document";
import { INVALID_DOCUMENT_MESSAGE } from "@/lib/web/editor/fields";
import { requireWebPermission } from "@/lib/web/permissions";
import { WebPageEditor } from "./editor";

export default async function EditWebPagePage(props: { params: Promise<{ id: string }> }) {
  await requireWebPermission();
  const { id } = await props.params;
  const page = await getWebPage(id);
  if (!page) notFound();
  const document = webDocumentSchema.safeParse(page.draft_document);

  return (
    <div className="space-y-3">
      <Breadcrumbs
        items={[
          { label: "Páginas web", href: "/web-pages" },
          { label: page.internal_name, href: `/web-pages/${page.id}` },
          { label: "Editar" },
        ]}
      />
      {document.success ? (
        <WebPageEditor
          page={{
            id: page.id,
            name: page.internal_name,
            publicName: page.public_name,
            template: page.template,
            palette: page.palette,
            version: page.draftVersion,
            document: document.data,
          }}
        />
      ) : (
        <Card className="p-5">
          <p role="alert" className="crm-error">{INVALID_DOCUMENT_MESSAGE}</p>
        </Card>
      )}
    </div>
  );
}
