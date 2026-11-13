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
        <div className="p-5 sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-4"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700"><Building2 size={23}/></span><div><p className="crm-kicker">Ficha de empresa</p><h2 className="mt-1 text-xl font-bold tracking-[-.035em] text-ink">{company.name}</h2><p className="mt-1 text-xs text-secondary">{company.trade_name || "Cuenta de empresa"}</p></div></div><Link href={`/sales/customers/company/${company.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-white px-3.5 text-xs font-bold text-secondary hover:bg-card"><Receipt size={14}/> Ficha comercial</Link></div></div>
        <SectionTabs items={[{ label: "Resumen", href: "#resumen", active: true }, { label: `Contactos (${contacts.length})`, href: "#contactos" }, { label: `Solicitudes (${requests.length})`, href: "#solicitudes" }]} />
      </section>

      <div id="resumen" className="grid scroll-mt-24 grid-cols-1 gap-4 xl:grid-cols-[.78fr_1.22fr]">
        <div className="space-y-4">
          <section className="crm-card rounded-2xl p-5"><h3 className="text-xs font-bold text-ink">Información de la cuenta</h3><dl className="mt-4 space-y-4">
            <div className="flex gap-3"><Mail size={15} className="mt-0.5 text-muted"/><div><dt className="text-[10px] text-muted">Email</dt><dd className="text-xs font-medium text-secondary">{company.email || "—"}</dd></div></div>
            <div className="flex gap-3"><Phone size={15} className="mt-0.5 text-muted"/><div><dt className="text-[10px] text-muted">Teléfono</dt><dd className="text-xs font-medium text-secondary">{company.phone || "—"}</dd></div></div>
            <div className="flex gap-3"><Globe2 size={15} className="mt-0.5 text-muted"/><div><dt className="text-[10px] text-muted">Web</dt><dd className="break-all text-xs font-medium text-secondary">{company.website || "—"}</dd></div></div>
            <div className="flex gap-3"><MapPin size={15} className="mt-0.5 text-muted"/><div><dt className="text-[10px] text-muted">Ubicación</dt><dd className="text-xs font-medium text-secondary">{[company.city,company.country].filter(Boolean).join(", ") || "—"}</dd></div></div>
          </dl></section>

          <section id="contactos" className="crm-card scroll-mt-24 rounded-2xl p-5"><div className="flex items-center justify-between"><div className="flex items-center gap-2"><Users size={15} className="text-brand-700"/><h3 className="text-xs font-bold text-ink">Contactos</h3></div><span className="rounded-full bg-card px-2 py-1 text-[9px] font-bold text-secondary">{contacts.length}</span></div><div className="mt-3 divide-y divide-line-soft">{contacts.map(c=><Link key={c.id} href={`/contacts/${c.id}`} className="flex items-center justify-between py-3 hover:opacity-75"><div><p className="text-xs font-semibold text-ink">{c.first_name} {c.last_name}</p><p className="mt-0.5 text-[10px] text-muted">{c.email}</p></div><ArrowUpRight size={13} className="text-muted"/></Link>)}{contacts.length===0&&<div className="py-6 text-center"><p className="text-xs font-bold text-ink">Sin contactos asociados</p><p className="mt-1 text-[10px] text-muted">Vincula un contacto para verlo aquí.</p></div>}</div></section>
        </div>

        <section id="solicitudes" className="crm-card scroll-mt-24 overflow-hidden rounded-2xl"><div className="border-b border-line-soft px-5 py-4"><div className="flex items-center gap-2"><MessageSquareText size={14} className="text-brand-700"/><h3 className="text-xs font-bold text-ink">Solicitudes de la empresa</h3></div><p className="mt-1 text-[10px] text-muted">Historial comercial completo.</p></div><div className="divide-y divide-line-soft">{requests.map((r:any)=><Link key={r.id} href={`/requests/${r.id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-card"><div className="min-w-0"><p className="truncate text-xs font-bold text-ink">{r.subject}</p><p className="mt-0.5 text-[10px] text-muted">{r.contacts?.first_name} {r.contacts?.last_name}</p></div><StatusBadge status={r.status}/></Link>)}{requests.length===0&&<div className="px-5 py-12 text-center"><p className="text-xs font-bold text-ink">Sin solicitudes</p><p className="mt-1 text-[10px] text-muted">Las solicitudes vinculadas a esta empresa aparecerán aquí.</p></div>}</div></section>
      </div>
    </div>
  );
}
