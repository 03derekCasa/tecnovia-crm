import Link from "next/link";
import { StatCard } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { countContacts, listRecentContacts } from "@/lib/services/contacts";
import { countCompanies } from "@/lib/services/companies";
import { countRequestsByStatus, listRecentRequests } from "@/lib/services/requests";
import { getMyWorkspace } from "@/lib/services/people";
import { requireUser } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { format } from "date-fns";
import {
  Users,
  Building2,
  Inbox,
  ArrowUpRight,
  Clock3,
  WalletCards,
  CalendarDays,
  ClipboardList,
  FolderOpen,
  KanbanSquare,
  UserRound,
  CheckCircle2,
} from "lucide-react";

function Initials({ first, last }: { first?: string; last?: string }) {
  return <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-[#F4F4F8] text-[10px] font-bold text-[#55545F]">{(first?.[0] || "").toUpperCase()}{(last?.[0] || "").toUpperCase()}</span>;
}

async function AdminDashboard({ name }: { name: string }) {
  const supabase = await createServerSupabaseClient();
  const [totalContacts, totalCompanies, statusCounts, recentRequests, recentContacts, employeesResult, internalRequestsResult, absencesResult, oppsResult] = await Promise.all([
    countContacts(),
    countCompanies(),
    countRequestsByStatus(),
    listRecentRequests(6),
    listRecentContacts(6),
    supabase.from("profiles").select("id", { count: "exact", head: true }),
    supabase.from("employee_requests").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
    supabase.from("absences").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
    supabase.from("opportunities").select("value,stage").not("request_id", "is", null),
  ]);

  const totalRequests = Object.values(statusCounts).reduce((a,b)=>a+b,0);
  const pendingWeb = statusCounts.NEW + statusCounts.IN_PROGRESS + statusCounts.CONTACTED;
  const openPipeline = (oppsResult.data ?? []).filter((o:any)=>!["WON","LOST"].includes(o.stage)).reduce((sum:number,o:any)=>sum+Number(o.value||0),0);

  return (
    <div className="space-y-6">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-brand-600">Workspace</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116] sm:text-[28px]">Buenos días{name ? `, ${name}` : ""}</h2><p className="mt-1 text-xs text-[#55545F]">Ventas, solicitudes y equipo en una sola vista.</p></div>
        <div className="flex flex-wrap gap-2"><Link href="/opportunities" className="inline-flex items-center gap-2 rounded-xl bg-[#111116] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2a2a31]"><KanbanSquare size={14}/> Abrir pipeline</Link><Link href="/calendar" className="inline-flex items-center gap-2 rounded-xl border border-[#D2D1DD] bg-white px-3.5 py-2 text-xs font-semibold text-[#55545F] shadow-sm hover:bg-[#F4F4F8]"><CalendarDays size={14}/> Calendario</Link></div>
      </section>

      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Contactos" value={totalContacts} hint={`${totalCompanies} empresas`} icon={<Users size={17}/>} accent="blue" />
        <StatCard label="Solicitudes web" value={pendingWeb} hint={`${statusCounts.NEW} nuevas`} icon={<Inbox size={17}/>} accent="amber" />
        <StatCard label="Equipo" value={employeesResult.count ?? 0} hint={`${internalRequestsResult.count ?? 0} peticiones pendientes`} icon={<UserRound size={17}/>} accent="cyan" />
        <StatCard label="Pipeline abierto" value={new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR",maximumFractionDigits:0}).format(openPipeline)} hint={`${absencesResult.count ?? 0} ausencias por revisar`} icon={<KanbanSquare size={17}/>} accent="green" />
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[1.4fr_.8fr]">
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-[#E3E2EC] px-5 py-4"><div><h3 className="text-sm font-bold text-[#111116]">Solicitudes web recientes</h3><p className="mt-0.5 text-[10px] text-[#8A8996]">Leads recibidos. Tú decides cuándo convertirlos en contactos.</p></div><Link href="/requests" className="text-[11px] font-bold text-brand-600">Ver todas</Link></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left"><thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]"><tr><th className="px-5 py-3">Solicitud</th><th className="px-4 py-3">Remitente</th><th className="px-4 py-3">Estado</th><th className="px-5 py-3 text-right">Fecha</th></tr></thead><tbody className="divide-y divide-[#E3E2EC]">{recentRequests.map((r:any)=>{const person=r.contacts?`${r.contacts.first_name||""} ${r.contacts.last_name||""}`.trim():`${r.lead_first_name||""} ${r.lead_last_name||""}`.trim()||r.lead_email||"Lead web";return <tr key={r.id} className="crm-table-row"><td className="px-5 py-3.5"><Link href={`/requests/${r.id}`} className="block max-w-[300px] truncate text-xs font-bold text-[#111116] hover:text-brand-600">{r.subject}</Link><p className="mt-0.5 text-[10px] text-[#8A8996]">{r.companies?.name || r.lead_company_name || "Sin empresa"}</p></td><td className="px-4 py-3.5 text-xs text-[#55545F]">{person}</td><td className="px-4 py-3.5"><StatusBadge status={r.status}/></td><td className="px-5 py-3.5 text-right text-[10px] text-[#8A8996]">{format(new Date(r.created_at),"dd/MM/yyyy")}</td></tr>})}{recentRequests.length===0&&<tr><td colSpan={4} className="px-5 py-10 text-center text-xs text-[#8A8996]">Sin solicitudes todavía.</td></tr>}</tbody></table></div>
        </div>

        <div className="space-y-4">
          <div className="crm-card rounded-2xl p-5"><div className="flex items-center justify-between"><div><h3 className="text-sm font-bold text-[#111116]">Atención del equipo</h3><p className="mt-0.5 text-[10px] text-[#8A8996]">Pendientes administrativos</p></div><Clock3 size={17} className="text-attention-500"/></div><div className="mt-4 grid grid-cols-2 gap-2"><Link href="/employee-requests" className="rounded-xl bg-[#F4F4F8] p-3 hover:bg-[#F4F4F8]"><p className="text-[10px] text-[#8A8996]">Solicitudes</p><p className="mt-1 text-xl font-bold text-[#111116]">{internalRequestsResult.count ?? 0}</p></Link><Link href="/calendar" className="rounded-xl bg-[#F4F4F8] p-3 hover:bg-[#F4F4F8]"><p className="text-[10px] text-[#8A8996]">Ausencias</p><p className="mt-1 text-xl font-bold text-[#111116]">{absencesResult.count ?? 0}</p></Link></div></div>
          <div className="crm-card rounded-2xl p-5"><div className="flex items-center justify-between"><h3 className="text-sm font-bold text-[#111116]">Contactos recientes</h3><Link href="/contacts" className="text-[10px] font-bold text-brand-600">Ver todos</Link></div><div className="mt-3 divide-y divide-[#E3E2EC]">{recentContacts.map((c:any)=><Link key={c.id} href={`/contacts/${c.id}`} className="flex items-center gap-3 py-3 first:pt-1 hover:opacity-75"><Initials first={c.first_name} last={c.last_name}/><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-[#111116]">{c.first_name} {c.last_name}</p><p className="truncate text-[10px] text-[#8A8996]">{c.companies?.name || c.email}</p></div><ArrowUpRight size={12} className="text-[#8A8996]"/></Link>)}{recentContacts.length===0&&<p className="py-6 text-center text-xs text-[#8A8996]">Sin contactos todavía.</p>}</div></div>
        </div>
      </section>
    </div>
  );
}

async function EmployeeDashboard({ name }: { name: string }) {
  const { documents, payrolls, requests, absences, coverages, profile } = await getMyWorkspace();
  const pendingRequests = requests.filter((r:any)=>r.status === "PENDING").length;
  const pendingAbsences = absences.filter((a:any)=>a.status === "PENDING").length;
  const pendingCoverage = coverages.filter((c:any)=>c.status === "PENDING").length;
  const latestPayroll = payrolls[0] as any;

  return (
    <div className="space-y-6">
      <section><p className="text-[10px] font-bold uppercase tracking-[.16em] text-brand-600">Mi espacio</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116] sm:text-[28px]">Buenos días{name ? `, ${name}` : ""}</h2><p className="mt-1 text-xs text-[#55545F]">Aquí tienes un resumen de tu información y tareas internas.</p></section>
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Documentos" value={documents.length} hint="Disponibles" icon={<FolderOpen size={17}/>} accent="blue" />
        <StatCard label="Nóminas" value={payrolls.length} hint={latestPayroll ? `${latestPayroll.period_month}/${latestPayroll.period_year}` : "Sin publicar"} icon={<WalletCards size={17}/>} accent="cyan" />
        <StatCard label="Solicitudes" value={pendingRequests} hint="Pendientes" icon={<ClipboardList size={17}/>} accent="amber" />
        <StatCard label="Ausencias" value={pendingAbsences} hint={`${pendingCoverage} coberturas por responder`} icon={<CalendarDays size={17}/>} accent="green" />
      </section>
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_.85fr]">
        <div className="crm-card rounded-2xl p-5"><div className="flex items-center justify-between"><div><h3 className="text-sm font-bold text-[#111116]">Accesos rápidos</h3><p className="mt-0.5 text-[10px] text-[#8A8996]">Todo lo importante de tu portal</p></div></div><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3"><Link href="/me" className="rounded-xl border border-[#D2D1DD] p-4 hover:border-brand-200 hover:bg-brand-50/30"><UserRound size={17} className="text-brand-600"/><p className="mt-3 text-xs font-bold text-[#111116]">Mis datos</p><p className="mt-1 text-[10px] text-[#8A8996]">Información personal</p></Link><Link href="/documents" className="rounded-xl border border-[#D2D1DD] p-4 hover:border-brand-200 hover:bg-brand-50/30"><FolderOpen size={17} className="text-brand-600"/><p className="mt-3 text-xs font-bold text-[#111116]">Documentos</p><p className="mt-1 text-[10px] text-[#8A8996]">Contratos y archivos</p></Link><Link href="/my-payroll" className="rounded-xl border border-[#D2D1DD] p-4 hover:border-brand-200 hover:bg-brand-50/30"><WalletCards size={17} className="text-brand-700"/><p className="mt-3 text-xs font-bold text-[#111116]">Nóminas</p><p className="mt-1 text-[10px] text-[#8A8996]">Consulta recibos</p></Link><Link href="/employee-requests" className="rounded-xl border border-[#D2D1DD] p-4 hover:border-brand-200 hover:bg-brand-50/30"><ClipboardList size={17} className="text-brand-700"/><p className="mt-3 text-xs font-bold text-[#111116]">Solicitudes</p><p className="mt-1 text-[10px] text-[#8A8996]">Pide ayuda o documentos</p></Link><Link href="/calendar" className="rounded-xl border border-[#D2D1DD] p-4 hover:border-brand-200 hover:bg-brand-50/30"><CalendarDays size={17} className="text-brand-700"/><p className="mt-3 text-xs font-bold text-[#111116]">Calendario</p><p className="mt-1 text-[10px] text-[#8A8996]">Ausencias y cobertura</p></Link></div></div>
        <div className="space-y-4"><div className="crm-card rounded-2xl p-5"><h3 className="text-sm font-bold text-[#111116]">Perfil laboral</h3><dl className="mt-4 space-y-3 text-xs"><div><dt className="text-[10px] text-[#8A8996]">Puesto</dt><dd className="font-semibold text-[#55545F]">{profile.job_title || "—"}</dd></div><div><dt className="text-[10px] text-[#8A8996]">Departamento</dt><dd className="font-semibold text-[#55545F]">{profile.department || "—"}</dd></div><div><dt className="text-[10px] text-[#8A8996]">Email</dt><dd className="font-semibold text-[#55545F]">{profile.email}</dd></div></dl></div>{latestPayroll&&<div className="crm-card rounded-2xl p-5"><div className="flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#8A8996]">Última nómina</p><p className="mt-2 text-2xl font-bold tracking-[-.04em] text-[#111116]">{new Intl.NumberFormat("es-ES",{style:"currency",currency:latestPayroll.currency||"EUR"}).format(Number(latestPayroll.net_amount||0))}</p><p className="mt-1 text-[10px] text-[#8A8996]">Neto · {latestPayroll.period_month}/{latestPayroll.period_year}</p></div><WalletCards size={20} className="text-brand-700"/></div><Link href="/my-payroll" className="mt-4 inline-flex items-center gap-1.5 text-[10px] font-bold text-brand-600">Ver nóminas <ArrowUpRight size={11}/></Link></div>}</div>
      </section>
    </div>
  );
}

export default async function DashboardPage() {
  const { profile } = await requireUser();
  const name = profile.first_name || "";
  return profile.role === "ADMIN" ? <AdminDashboard name={name}/> : <EmployeeDashboard name={name}/>;
}
