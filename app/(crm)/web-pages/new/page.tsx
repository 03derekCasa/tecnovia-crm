import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { getCompanyName } from "@/lib/services/web/pages";
import { requireWebPermission } from "@/lib/web/permissions";
import { CreateWebPageWizard } from "./wizard";

export default async function NewWebPagePage() {
  await requireWebPermission();
  const companyName = await getCompanyName();

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Breadcrumbs items={[{ label: "Páginas web", href: "/web-pages" }, { label: "Crear landing page" }]} />
      <header>
        <p className="crm-kicker">Web</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-ink">Crear landing page</h2>
        <p className="mt-1 text-xs text-secondary">Se crea como borrador con contenido de ejemplo que podrás editar después.</p>
      </header>
      <CreateWebPageWizard companyName={companyName} />
    </div>
  );
}
