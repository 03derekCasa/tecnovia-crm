import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { Card } from "@/components/ui/card";
import { singleParam } from "@/lib/sales/params";
import { getWebPage } from "@/lib/services/web/pages";
import { webDocumentSchema } from "@/lib/web/document";
import { INVALID_DOCUMENT_MESSAGE } from "@/lib/web/editor/fields";
import { requireWebPermission } from "@/lib/web/permissions";
import { WebPageEditor } from "./editor";

export default async function EditWebPagePage(props: {
  params: Promise<{ id: string }>;
  /** `section` opens the editor with that section selected (links from the publish panel issues). */
  searchParams: Promise<{ section?: string | string[] }>;
}) {
  await requireWebPermission();
  const [{ id }, searchParams] = await Promise.all([props.params, props.searchParams]);
  const page = await getWebPage(id);
  // Archived pages are out of the list and cannot be edited.
  if (!page || page.status === "archived") notFound();
  const document = webDocumentSchema.safeParse(page.draft_document);

  return (
    <div className="space-y-3">
      {/* No links: leaving goes through the top bar, which saves pending changes first. */}
      <Breadcrumbs items={[{ label: "Páginas web" }, { label: page.internal_name }, { label: "Editar" }]} />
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
          initialSectionId={singleParam(searchParams.section)}
        />
      ) : (
        <Card className="p-5">
          <p role="alert" className="crm-error">{INVALID_DOCUMENT_MESSAGE}</p>
        </Card>
      )}
    </div>
  );
}
