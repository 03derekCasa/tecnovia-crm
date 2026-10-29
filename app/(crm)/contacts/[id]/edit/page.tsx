import Link from "next/link";
import { notFound } from "next/navigation";
import { Save } from "lucide-react";
import { getContact } from "@/lib/services/contacts";
import { listCompanies } from "@/lib/services/companies";
import { updateContactAction } from "./actions";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { SearchSelect } from "@/components/forms/search-select";
import { SubmitButton } from "@/components/forms/submit-button";

export default async function EditContactPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const [contact, companies] = await Promise.all([getContact(params.id), listCompanies()]);
  if (!contact) notFound();
  const displayName = [contact.first_name, contact.last_name].filter(Boolean).join(" ") || contact.email;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Breadcrumbs items={[{ label: "Contactos", href: "/contacts" }, { label: displayName, href: `/contacts/${params.id}` }, { label: "Editar" }]} />
      <div>
        <p className="crm-kicker">Ficha editable</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Editar contacto</h2>
        <p className="mt-1 text-xs text-[#55545F]">Actualiza sus datos sin perder el historial asociado.</p>
      </div>

      <form action={updateContactAction.bind(null, params.id)} className="crm-card rounded-2xl p-5 sm:p-6">
        <section className="crm-form-section !mt-0 !border-0 !pt-0">
          <h3 className="crm-form-title">Identidad</h3>
          <p className="crm-form-copy">Datos básicos que identifican al contacto.</p>
          <div className="mt-4 max-w-2xl space-y-4">
            <div><label className="crm-label crm-label-required" htmlFor="edit-firstName">Nombre</label><input id="edit-firstName" name="firstName" required defaultValue={contact.first_name} className="crm-field" /></div>
            <div><label className="crm-label" htmlFor="edit-lastName">Apellidos</label><input id="edit-lastName" name="lastName" defaultValue={contact.last_name || ""} className="crm-field" /></div>
            <div><label className="crm-label crm-label-required" htmlFor="edit-email">Email</label><input id="edit-email" name="email" type="email" required defaultValue={contact.email} className="crm-field" /><p className="crm-help">Se usa para identificar el contacto y relacionar sus solicitudes.</p></div>
            <div><label className="crm-label" htmlFor="edit-phone">Teléfono</label><input id="edit-phone" name="phone" defaultValue={contact.phone || ""} className="crm-field" /></div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Empresa y puesto</h3>
          <p className="crm-form-copy">Busca la empresa en vez de recorrer un desplegable largo.</p>
          <div className="mt-4 max-w-2xl space-y-4">
            <SearchSelect
              name="companyId"
              label="Empresa"
              defaultValue={contact.company_id || ""}
              options={companies.map((c: any) => ({ value: c.id, label: c.name, meta: c.email || c.tax_id || undefined }))}
              placeholder="Escribe el nombre de la empresa…"
              createLabel="Crear empresa"
              onCreateHref="/companies/new"
            />
            <div><label className="crm-label" htmlFor="edit-jobTitle">Cargo</label><input id="edit-jobTitle" name="jobTitle" defaultValue={contact.job_title || ""} className="crm-field" /></div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Ubicación</h3>
          <div className="mt-4 max-w-2xl space-y-4">
            <div><label className="crm-label" htmlFor="edit-address">Dirección</label><input id="edit-address" name="address" defaultValue={contact.address || ""} className="crm-field" /></div>
            <div><label className="crm-label" htmlFor="edit-city">Ciudad</label><input id="edit-city" name="city" defaultValue={contact.city || ""} className="crm-field" /></div>
            <div><label className="crm-label" htmlFor="edit-postalCode">Código postal</label><input id="edit-postalCode" name="postalCode" defaultValue={contact.postal_code || ""} className="crm-field" /></div>
            <div><label className="crm-label" htmlFor="edit-country">País</label><input id="edit-country" name="country" defaultValue={contact.country || ""} className="crm-field" /></div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Notas internas</h3>
          <div className="mt-4 max-w-2xl"><label className="crm-label" htmlFor="edit-notes">Notas</label><textarea id="edit-notes" name="notes" rows={5} defaultValue={contact.notes || ""} className="crm-field" /><p className="crm-help">Añade contexto, acuerdos o próximos pasos. No se muestra al contacto.</p></div>
        </section>

        <div className="mt-7 flex flex-wrap items-center gap-2 border-t border-[#E3E2EC] pt-5">
          <SubmitButton pendingText="Guardando cambios…"><Save size={14}/> Guardar contacto</SubmitButton>
          <Link href={`/contacts/${params.id}`} className="inline-flex min-h-10 items-center rounded-[10px] border border-[#D2D1DD] bg-white px-4 text-xs font-semibold text-[#55545F] hover:bg-[#F4F4F8]">Cancelar</Link>
        </div>
      </form>
    </div>
  );
}
