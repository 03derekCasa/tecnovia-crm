import Link from "next/link";
import { listCompanies } from "@/lib/services/companies";
import { createContactAction } from "./actions";
import { UserPlus } from "lucide-react";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { SearchSelect } from "@/components/forms/search-select";
import { SubmitButton } from "@/components/forms/submit-button";

export default async function NewContactPage() {
  const companies = await listCompanies();
  const companyOptions = companies.map((company: any) => ({
    value: company.id,
    label: company.name,
    meta: [company.city, company.tax_id].filter(Boolean).join(" · "),
  }));

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Breadcrumbs items={[{ label: "Contactos", href: "/contacts" }, { label: "Nuevo contacto" }]} />

      <header>
        <p className="crm-kicker">Nuevo registro</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Crear contacto</h2>
        <p className="mt-1 text-xs text-[#55545F]">Añade la información esencial. Podrás completar o modificar la ficha después.</p>
      </header>

      <form action={createContactAction} className="crm-card rounded-2xl p-5 sm:p-7">
        <section className="crm-form-section">
          <h3 className="crm-form-title">Identidad</h3>
          <p className="crm-form-copy">Datos principales para reconocer a la persona en el CRM.</p>
          <div className="mt-4 space-y-4">
            <div>
              <label className="crm-label crm-label-required" htmlFor="firstName">Nombre</label>
              <input id="firstName" name="firstName" required autoComplete="given-name" className="crm-field" />
            </div>
            <div>
              <label className="crm-label" htmlFor="lastName">Apellidos</label>
              <input id="lastName" name="lastName" autoComplete="family-name" className="crm-field" />
            </div>
            <div>
              <label className="crm-label" htmlFor="jobTitle">Cargo</label>
              <input id="jobTitle" name="jobTitle" className="crm-field" placeholder="Ej. Responsable de compras" />
            </div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Contacto</h3>
          <p className="crm-form-copy">El email identifica de forma única al contacto.</p>
          <div className="mt-4 space-y-4">
            <div>
              <label className="crm-label crm-label-required" htmlFor="email">Email</label>
              <input id="email" name="email" type="email" required autoComplete="email" className="crm-field" />
              <p className="crm-help">Usaremos este email para localizar el contacto y evitar duplicados.</p>
            </div>
            <div>
              <label className="crm-label" htmlFor="phone">Teléfono</label>
              <input id="phone" name="phone" type="tel" autoComplete="tel" className="crm-field" />
            </div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Empresa y ubicación</h3>
          <p className="crm-form-copy">Busca en lugar de recorrer listas largas. También puedes crear una empresa sin salir del flujo.</p>
          <div className="mt-4 space-y-4">
            <SearchSelect name="companyId" label="Empresa" options={companyOptions} createLabel="Crear empresa" onCreateHref="/companies/new" />
            <div>
              <label className="crm-label" htmlFor="city">Ciudad</label>
              <input id="city" name="city" autoComplete="address-level2" className="crm-field" />
            </div>
            <div>
              <label className="crm-label" htmlFor="country">País</label>
              <input id="country" name="country" autoComplete="country-name" className="crm-field" />
            </div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Notas</h3>
          <p className="crm-form-copy">Contexto interno para el equipo. No se muestra al contacto.</p>
          <div className="mt-4">
            <label className="crm-label" htmlFor="notes">Notas internas</label>
            <textarea id="notes" name="notes" rows={5} className="crm-field" placeholder="Ej. Próxima llamada, preferencias, acuerdos…" />
          </div>
        </section>

        <div className="mt-7 flex flex-wrap justify-end gap-2 border-t border-[#E3E2EC] pt-5">
          <Link href="/contacts" className="inline-flex min-h-10 items-center rounded-[10px] border border-[#D2D1DD] bg-white px-4 text-xs font-bold text-[#55545F] hover:bg-[#F4F4F8]">Cancelar</Link>
          <SubmitButton pendingText="Creando contacto…"><UserPlus size={14}/> Crear contacto</SubmitButton>
        </div>
      </form>
    </div>
  );
}
