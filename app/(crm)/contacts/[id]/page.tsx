import Link from "next/link";
import { notFound } from "next/navigation";
import { getContactWithHistory } from "@/lib/services/contacts";
import { StatusBadge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { SectionTabs } from "@/components/navigation/section-tabs";
import { Building2, Mail, Phone, BriefcaseBusiness, MapPin, FileText, ArrowUpRight, Pencil, MessageSquareText, Receipt } from "lucide-react";

export default async function ContactDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { contact, requests } = await getContactWithHistory(params.id);
  if (!contact) notFound();
  const company = contact.companies as any;
  const initials = `${contact.first_name?.[0] || ""}${contact.last_name?.[0] || ""}`.toUpperCase();
  const fullName = `${contact.first_name} ${contact.last_name || ""}`.trim();

  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: "Contactos", href: "/contacts" }, { label: fullName }]} />

      <section className="crm-card overflow-hidden rounded-2xl">
        <div className="p-5 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-sm font-black text-brand-700">{initials}</span>
              <div>
                <p className="crm-kicker">Ficha de contacto</p>
                <h2 className="mt-1 text-xl font-bold tracking-[-.035em] text-ink">{fullName}</h2>
                <p className="mt-1 text-xs text-secondary">{contact.job_title || "Contacto"}{company?.name ? ` · ${company.name}` : ""}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href={`/contacts/${contact.id}/edit`} className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-white px-3.5 text-xs font-bold text-secondary hover:bg-card"><Pencil size={14}/> Editar</Link>
              <Link href={`/sales/customers/contact/${contact.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-white px-3.5 text-xs font-bold text-secondary hover:bg-card"><Receipt size={14}/> Ficha comercial</Link>
              <a href={`mailto:${contact.email}`} className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-ink px-3.5 text-xs font-bold text-white hover:bg-ink-hover"><Mail size={14}/> Escribir email</a>
              {contact.phone && <a href={`tel:${contact.phone}`} className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-white px-3.5 text-xs font-bold text-secondary hover:bg-card"><Phone size={14}/> Llamar</a>}
            </div>
          </div>
        </div>
        <SectionTabs items={[{ label: "Resumen", href: "#resumen", active: true }, { label: `Solicitudes (${requests.length})`, href: "#solicitudes" }, { label: "Notas", href: "#notas" }]} />
      </section>

      <div id="resumen" className="grid scroll-mt-24 grid-cols-1 gap-4 xl:grid-cols-[.82fr_1.18fr]">
        <div className="space-y-4">
          <section className="crm-card rounded-2xl p-5">
            <h3 className="text-xs font-bold text-ink">Información</h3>
            <dl className="mt-4 space-y-4 text-xs">
              <div className="flex gap-3"><Mail size={15} className="mt-0.5 text-muted"/><div><dt className="text-[10px] text-muted">Email</dt><dd className="font-medium text-secondary">{contact.email}</dd></div></div>
              <div className="flex gap-3"><Phone size={15} className="mt-0.5 text-muted"/><div><dt className="text-[10px] text-muted">Teléfono</dt><dd className="font-medium text-secondary">{contact.phone || "—"}</dd></div></div>
              <div className="flex gap-3"><BriefcaseBusiness size={15} className="mt-0.5 text-muted"/><div><dt className="text-[10px] text-muted">Cargo</dt><dd className="font-medium text-secondary">{contact.job_title || "—"}</dd></div></div>
              <div className="flex gap-3"><MapPin size={15} className="mt-0.5 text-muted"/><div><dt className="text-[10px] text-muted">Ubicación</dt><dd className="font-medium text-secondary">{[contact.city,contact.country].filter(Boolean).join(", ") || "—"}</dd></div></div>
            </dl>
          </section>

          <section className="crm-card rounded-2xl p-5">
            <div className="flex items-center gap-2"><Building2 size={15} className="text-brand-700"/><h3 className="text-xs font-bold text-ink">Empresa</h3></div>
            {company ? <Link href={`/companies/${company.id}`} className="mt-4 flex items-center justify-between rounded-xl bg-card p-3 hover:bg-brand-50"><div><p className="text-xs font-bold text-ink">{company.name}</p><p className="mt-0.5 text-[10px] text-muted">Abrir cuenta asociada</p></div><ArrowUpRight size={14} className="text-muted"/></Link> : <p className="mt-3 text-xs text-muted">Sin empresa asociada.</p>}
          </section>

          <section id="notas" className="crm-card scroll-mt-24 rounded-2xl p-5">
            <div className="flex items-center gap-2"><FileText size={15} className="text-muted"/><h3 className="text-xs font-bold text-ink">Notas</h3></div>
            <p className="mt-3 whitespace-pre-wrap text-xs leading-5 text-secondary">{contact.notes || "No hay notas internas para este contacto."}</p>
          </section>
        </div>

        <section id="solicitudes" className="crm-card scroll-mt-24 overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-line-soft px-5 py-4"><div><div className="flex items-center gap-2"><MessageSquareText size={14} className="text-brand-700"/><h3 className="text-xs font-bold text-ink">Historial de solicitudes</h3></div><p className="mt-1 text-[10px] text-muted">Actividad comercial relacionada con esta persona.</p></div></div>
          <div className="divide-y divide-line-soft">{requests.map(r=><Link key={r.id} href={`/requests/${r.id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-card"><div className="min-w-0"><p className="truncate text-xs font-bold text-ink">{r.subject}</p><p className="mt-0.5 text-[10px] text-muted">Solicitud comercial</p></div><StatusBadge status={r.status}/></Link>)}{requests.length===0&&<div className="px-5 py-12 text-center"><p className="text-xs font-bold text-ink">Sin solicitudes relacionadas</p><p className="mt-1 text-[10px] text-muted">Cuando una solicitud se vincule a este contacto aparecerá aquí.</p></div>}</div>
        </section>
      </div>
    </div>
  );
}
