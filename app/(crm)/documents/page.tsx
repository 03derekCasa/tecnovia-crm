import { getMyWorkspace } from "@/lib/services/people";
import { FileText, ExternalLink, FolderOpen } from "lucide-react";
import { format } from "date-fns";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionTabs } from "@/components/navigation/section-tabs";

export default async function DocumentsPage() {
  const { documents } = await getMyWorkspace();
  return (
    <div className="space-y-5">
      <div><p className="crm-kicker">Mi espacio</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Mis documentos</h2><p className="mt-1 text-xs text-[#55545F]">Documentación que Tecnovia ha puesto a tu disposición.</p></div>
      <SectionTabs items={[{ label: "Ficha", href: "/me" }, { label: "Documentos", href: "/documents", active: true }, { label: "Nóminas", href: "/my-payroll" }, { label: "Solicitudes", href: "/employee-requests" }]} />
      {documents.length === 0 ? (
        <EmptyState icon={<FolderOpen size={20}/>} title="Todavía no tienes documentos" description="Cuando administración publique contratos, certificados u otros archivos aparecerán aquí." />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {documents.map((d:any)=><article key={d.id} className="crm-card rounded-2xl p-4">
            <div className="flex items-start justify-between gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><FileText size={17}/></span>{d.signed_url&&<a href={d.signed_url} target="_blank" rel="noreferrer" aria-label={`Abrir ${d.title}`} className="grid h-8 w-8 place-items-center rounded-lg bg-[#F4F4F8] text-[#55545F] hover:bg-brand-50 hover:text-brand-700"><ExternalLink size={13}/></a>}</div>
            <p className="mt-4 text-sm font-bold text-[#111116]">{d.title}</p>
            <div className="mt-2 flex items-center justify-between text-[9px] uppercase tracking-[.08em] text-[#8A8996]"><span>{d.category}</span><span>{format(new Date(d.created_at),"dd/MM/yyyy")}</span></div>
            {d.notes&&<p className="mt-3 text-[11px] leading-5 text-[#55545F]">{d.notes}</p>}
          </article>)}
        </div>
      )}
    </div>
  );
}
