import Link from "next/link";
import { notFound } from "next/navigation";
import { getCompanyWithRelations } from "@/lib/services/companies";
import { StatusBadge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { SectionTabs } from "@/components/navigation/section-tabs";
import { Building2, Globe2, Mail, Phone, MapPin, Users, ArrowUpRight, MessageSquareText, Receipt } from "lucide-react";

export default async function CompanyDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { company, contacts, requests } = await getCompanyWithRelations(params.id);
  if (!company) notFound();
  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: "Empresas", href: "/companies" }, { label: company.name }]} />
      <section className="crm-card overflow-hidden rounded-2xl">
        <div className="p-5 sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-4"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700"><Building2 size={23}/></span><div><p className="crm-kicker">Ficha de empresa</p><h2 className="mt-1 text-xl font-bold tracking-[-.035em] text-[#111116]">{company.name}</h2><p className="mt-1 text-xs text-[#55545F]">{company.trade_name || "Cuenta de empresa"}</p></div></div><Link href={`/sales/customers/company/${company.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-[#D2D1DD] bg-white px-3.5 text-xs font-bold text-[#55545F] hover:bg-[#F4F4F8]"><Receipt size={14}/> Ficha comercial</Link></div></div>
        <SectionTabs items={[{ label: "Resumen", href: "#resumen", active: true }, { label: `Contactos (${contacts.length})`, href: "#contactos" }, { label: `Solicitudes (${requests.length})`, href: "#solicitudes" }]} />
      </section>

      <div id="resumen" className="grid scroll-mt-24 grid-cols-1 gap-4 xl:grid-cols-[.78fr_1.22fr]">
        <div className="space-y-4">
          <section className="crm-card rounded-2xl p-5"><h3 className="text-xs font-bold text-[#111116]">Información de la cuenta</h3><dl className="mt-4 space-y-4">
            <div className="flex gap-3"><Mail size={15} className="mt-0.5 text-[#8A8996]"/><div><dt className="text-[10px] text-[#8A8996]">Email</dt><dd className="text-xs font-medium text-[#55545F]">{company.email || "—"}</dd></div></div>
            <div className="flex gap-3"><Phone size={15} className="mt-0.5 text-[#8A8996]"/><div><dt className="text-[10px] text-[#8A8996]">Teléfono</dt><dd className="text-xs font-medium text-[#55545F]">{company.phone || "—"}</dd></div></div>
            <div className="flex gap-3"><Globe2 size={15} className="mt-0.5 text-[#8A8996]"/><div><dt className="text-[10px] text-[#8A8996]">Web</dt><dd className="break-all text-xs font-medium text-[#55545F]">{company.website || "—"}</dd></div></div>
            <div className="flex gap-3"><MapPin size={15} className="mt-0.5 text-[#8A8996]"/><div><dt className="text-[10px] text-[#8A8996]">Ubicación</dt><dd className="text-xs font-medium text-[#55545F]">{[company.city,company.country].filter(Boolean).join(", ") || "—"}</dd></div></div>
          </dl></section>

          <section id="contactos" className="crm-card scroll-mt-24 rounded-2xl p-5"><div className="flex items-center justify-between"><div className="flex items-center gap-2"><Users size={15} className="text-brand-700"/><h3 className="text-xs font-bold text-[#111116]">Contactos</h3></div><span className="rounded-full bg-[#F4F4F8] px-2 py-1 text-[9px] font-bold text-[#55545F]">{contacts.length}</span></div><div className="mt-3 divide-y divide-[#E3E2EC]">{contacts.map(c=><Link key={c.id} href={`/contacts/${c.id}`} className="flex items-center justify-between py-3 hover:opacity-75"><div><p className="text-xs font-semibold text-[#111116]">{c.first_name} {c.last_name}</p><p className="mt-0.5 text-[10px] text-[#8A8996]">{c.email}</p></div><ArrowUpRight size={13} className="text-[#8A8996]"/></Link>)}{contacts.length===0&&<div className="py-6 text-center"><p className="text-xs font-bold text-[#111116]">Sin contactos asociados</p><p className="mt-1 text-[10px] text-[#8A8996]">Vincula un contacto para verlo aquí.</p></div>}</div></section>
        </div>

        <section id="solicitudes" className="crm-card scroll-mt-24 overflow-hidden rounded-2xl"><div className="border-b border-[#E3E2EC] px-5 py-4"><div className="flex items-center gap-2"><MessageSquareText size={14} className="text-brand-700"/><h3 className="text-xs font-bold text-[#111116]">Solicitudes de la empresa</h3></div><p className="mt-1 text-[10px] text-[#8A8996]">Historial comercial completo.</p></div><div className="divide-y divide-[#E3E2EC]">{requests.map((r:any)=><Link key={r.id} href={`/requests/${r.id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-[#F4F4F8]"><div className="min-w-0"><p className="truncate text-xs font-bold text-[#111116]">{r.subject}</p><p className="mt-0.5 text-[10px] text-[#8A8996]">{r.contacts?.first_name} {r.contacts?.last_name}</p></div><StatusBadge status={r.status}/></Link>)}{requests.length===0&&<div className="px-5 py-12 text-center"><p className="text-xs font-bold text-[#111116]">Sin solicitudes</p><p className="mt-1 text-[10px] text-[#8A8996]">Las solicitudes vinculadas a esta empresa aparecerán aquí.</p></div>}</div></section>
      </div>
    </div>
  );
}
