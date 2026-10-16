import Link from "next/link";
import { createCompanyAction } from "./actions";
import { Building2 } from "lucide-react";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { SubmitButton } from "@/components/forms/submit-button";

export default function NewCompanyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Breadcrumbs items={[{ label: "Empresas", href: "/companies" }, { label: "Nueva empresa" }]} />
      <header>
        <p className="crm-kicker">Nueva cuenta</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Crear empresa</h2>
        <p className="mt-1 text-xs text-[#55545F]">Registra la cuenta y después asocia contactos, solicitudes y oportunidades.</p>
      </header>

      <form action={createCompanyAction} className="crm-card rounded-2xl p-5 sm:p-7">
        <section className="crm-form-section">
          <h3 className="crm-form-title">Identificación</h3>
          <p className="crm-form-copy">Nombre legal y datos fiscales de la empresa.</p>
          <div className="mt-4 space-y-4">
            <div>
              <label className="crm-label crm-label-required" htmlFor="name">Nombre</label>
              <input id="name" name="name" required className="crm-field" />
            </div>
            <div>
              <label className="crm-label" htmlFor="tradeName">Nombre comercial</label>
              <input id="tradeName" name="tradeName" className="crm-field" />
            </div>
            <div>
              <label className="crm-label" htmlFor="taxId">CIF / NIF</label>
              <input id="taxId" name="taxId" className="crm-field" />
              <p className="crm-help">Introduce el identificador fiscal completo si lo conoces.</p>
            </div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Contacto</h3>
          <div className="mt-4 space-y-4">
            <div><label className="crm-label" htmlFor="email">Email</label><input id="email" name="email" type="email" className="crm-field" /></div>
            <div><label className="crm-label" htmlFor="phone">Teléfono</label><input id="phone" name="phone" type="tel" className="crm-field" /></div>
            <div><label className="crm-label" htmlFor="website">Web</label><input id="website" name="website" type="url" className="crm-field" placeholder="https://empresa.es" /></div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Ubicación</h3>
          <div className="mt-4 space-y-4">
            <div><label className="crm-label" htmlFor="city">Ciudad</label><input id="city" name="city" className="crm-field" /></div>
            <div><label className="crm-label" htmlFor="country">País</label><input id="country" name="country" className="crm-field" /></div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Notas</h3>
          <div className="mt-4"><label className="crm-label" htmlFor="notes">Notas internas</label><textarea id="notes" name="notes" rows={5} className="crm-field" placeholder="Contexto comercial, acuerdos o próximos pasos…" /></div>
        </section>

        <div className="mt-7 flex flex-wrap justify-end gap-2 border-t border-[#E3E2EC] pt-5">
          <Link href="/companies" className="inline-flex min-h-10 items-center rounded-[10px] border border-[#D2D1DD] bg-white px-4 text-xs font-bold text-[#55545F] hover:bg-[#F4F4F8]">Cancelar</Link>
          <SubmitButton pendingText="Creando empresa…"><Building2 size={14}/> Crear empresa</SubmitButton>
        </div>
      </form>
    </div>
  );
}
