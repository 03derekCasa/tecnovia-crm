import Link from "next/link";
import { listRequests } from "@/lib/services/requests";
import { listOpportunityRequestIds } from "@/lib/services/opportunities";
import { restoreOpportunityAction } from "./actions";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { format } from "date-fns";
import type { RequestStatus } from "@/lib/database.types";
import { Search, ArrowUpRight, SlidersHorizontal, UserPlus, KanbanSquare, RotateCcw, Inbox } from "lucide-react";
import { SubmitButton } from "@/components/forms/submit-button";

const STATUSES: { value: RequestStatus; label: string }[] = [
  { value:"NEW", label:"Nuevas" }, { value:"IN_PROGRESS", label:"En progreso" }, { value:"CONTACTED", label:"Contactadas" }, { value:"COMPLETED", label:"Completadas" }, { value:"CANCELLED", label:"Canceladas" },
];

export default async function RequestsPage(props: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const searchParams = await props.searchParams;
  const status = searchParams.status as RequestStatus | undefined;
  const [requests, opportunityRequestIds] = await Promise.all([
    listRequests({ status, search: searchParams.q }),
    listOpportunityRequestIds(),
  ]);
  const filtering = Boolean(searchParams.q || status);

  return (
    <div className="space-y-5">
      <header>
        <p className="crm-kicker">Bandeja comercial</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Solicitudes web</h2>
        <p className="mt-1 max-w-2xl text-xs text-[#55545F]">Revisa cada petición, decide si debe convertirse en contacto y gestiona su oportunidad asociada.</p>
      </header>

      <form className="crm-toolbar flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between" role="search">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] bg-[#F4F4F8] px-3">
          <Search size={15} className="text-[#8A8996]"/>
          <label htmlFor="request-search" className="sr-only">Buscar solicitudes</label>
          <input id="request-search" name="q" defaultValue={searchParams.q} placeholder="Asunto, email, empresa o contenido del mensaje" className="min-w-0 flex-1 bg-transparent py-2.5 text-xs text-[#111116] outline-none placeholder:text-[#8A8996]"/>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#8A8996]"><SlidersHorizontal size={13}/> Estado</span>
          <select name="status" defaultValue={status || ""} className="crm-field min-h-9 w-auto py-0 text-[11px]"><option value="">Todos</option>{STATUSES.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select>
          <button type="submit" className="rounded-[9px] bg-[#111116] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#2a2a31]">Aplicar</button>
          {filtering && <Link href="/requests" className="rounded-[9px] px-3 py-2 text-xs font-bold text-[#55545F] hover:bg-[#F4F4F8]">Limpiar</Link>}
        </div>
      </form>

      {requests.length === 0 ? (
        <EmptyState icon={<Inbox size={20}/>} title={filtering ? "No hay coincidencias" : "Todavía no hay solicitudes"} description={filtering ? "Cambia los filtros o prueba otra búsqueda." : "Cuando alguien envíe el formulario público, su solicitud aparecerá aquí con su oportunidad comercial."} />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-[#E3E2EC] px-5 py-3.5"><p className="text-[10px] font-bold text-[#55545F]">{requests.length} solicitud{requests.length === 1 ? "" : "es"}</p><p className="text-[9px] text-[#8A8996]">La oportunidad puede restaurarse sin perder la solicitud</p></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left">
              <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
                <tr><th className="px-5 py-3">Solicitud</th><th className="px-4 py-3">Persona</th><th className="px-4 py-3">Empresa</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3">Oportunidad</th><th className="px-4 py-3">Fecha</th><th className="px-5 py-3 text-right">Acción</th></tr>
              </thead>
              <tbody className="divide-y divide-[#E3E2EC]">
                {requests.map((r:any) => {
                  const name = r.contacts ? `${r.contacts.first_name || ""} ${r.contacts.last_name || ""}`.trim() : `${r.lead_first_name || ""} ${r.lead_last_name || ""}`.trim();
                  const email = r.contacts?.email || r.lead_email;
                  const company = r.companies?.name || r.lead_company_name;
                  return <tr key={r.id} className="crm-table-row">
                    <td className="px-5 py-3.5"><Link href={`/requests/${r.id}`} className="block max-w-[280px] truncate text-xs font-bold text-[#111116] hover:underline">{r.subject}</Link><p className="mt-0.5 max-w-[280px] truncate text-[10px] text-[#8A8996]">{r.message}</p></td>
                    <td className="px-4 py-3.5"><div className="flex items-center gap-2"><span className={`grid h-7 w-7 place-items-center rounded-lg text-[9px] font-bold ${r.contact_id ? "bg-brand-50 text-brand-700" : "bg-attention-50 text-attention-700"}`}>{(name?.[0] || "?").toUpperCase()}</span><div><p className="text-xs font-semibold text-[#55545F]">{name || "Sin nombre"}</p><p className="text-[10px] text-[#8A8996]">{email || "Sin email"}</p></div></div></td>
                    <td className="px-4 py-3.5 text-xs text-[#55545F]">{company || "—"}</td>
                    <td className="px-4 py-3.5"><div className="flex flex-wrap items-center gap-2"><StatusBadge status={r.status}/>{!r.contact_id && <span title="Todavía no forma parte del directorio de contactos" className="inline-flex items-center gap-1 rounded-full bg-attention-50 px-2 py-1 text-[9px] font-bold text-attention-700"><UserPlus size={10}/> Posible cliente</span>}</div></td>
                    <td className="px-4 py-3.5">{opportunityRequestIds.has(r.id) ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[9px] font-bold text-brand-700"><KanbanSquare size={10}/> En pipeline</span>
                    ) : (
                      <form action={restoreOpportunityAction.bind(null, r.id)}>
                        <SubmitButton variant="secondary" pendingText="Restaurando…" className="min-h-8 px-2.5 text-[9px]"><RotateCcw size={10}/> Restaurar</SubmitButton>
                      </form>
                    )}</td>
                    <td className="px-4 py-3.5 text-[10px] text-[#8A8996]">{format(new Date(r.created_at), "dd/MM/yyyy HH:mm")}</td>
                    <td className="px-5 py-3.5 text-right"><Link href={`/requests/${r.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-[#F4F4F8] px-2.5 text-[10px] font-bold text-[#55545F] hover:bg-brand-50 hover:text-brand-700">Más información <ArrowUpRight size={12}/></Link></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
