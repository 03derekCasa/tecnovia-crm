import Link from "next/link";
import { getMyWorkspace } from "@/lib/services/people";
import { WalletCards, ExternalLink, LockKeyhole, PenLine, CheckCircle2, AlertTriangle } from "lucide-react";
import { signPayrollAction } from "./actions";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionTabs } from "@/components/navigation/section-tabs";
import { SubmitButton } from "@/components/forms/submit-button";

const MONTHS = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];

export default async function MyPayrollPage() {
  const { payrolls, profile, signatureUrl } = await getMyWorkspace();
  const hasSignature = Boolean(profile.signature_storage_path && signatureUrl);

  return (
    <div className="space-y-5">
      <div><p className="crm-kicker">Mi espacio</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Mis nóminas</h2><p className="mt-1 text-xs text-[#55545F]">Consulta tus recibos publicados y firma la recepción de cada nómina con tu firma guardada.</p></div>
      <SectionTabs items={[{ label: "Ficha", href: "/me" }, { label: "Documentos", href: "/documents" }, { label: "Nóminas", href: "/my-payroll", active: true }, { label: "Solicitudes", href: "/employee-requests" }]} />
      <div className="inline-flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-[10px] font-semibold text-brand-700"><LockKeyhole size={13}/> Acceso privado: solo tú y los administradores autorizados pueden consultar estas nóminas.</div>

      {!hasSignature && (
        <section className="rounded-2xl border border-attention-100 bg-attention-50 p-4">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-attention-100 text-attention-700"><AlertTriangle size={15}/></span>
            <div className="flex-1"><p className="text-xs font-bold text-attention-700">Configura tu firma antes de firmar una nómina</p><p className="mt-1 text-[10px] leading-4 text-attention-700">Dibuja y guarda una firma personal una sola vez. Después podrás utilizarla para confirmar la recepción de tus nóminas.</p><Link href="/me#firma" className="mt-2 inline-flex text-[10px] font-bold text-attention-700 underline">Ir a configurar mi firma</Link></div>
          </div>
        </section>
      )}

      {payrolls.length === 0 ? (
        <EmptyState icon={<WalletCards size={20}/>} title="Todavía no tienes nóminas" description="Cuando administración publique un recibo salarial aparecerá aquí para que puedas consultarlo y firmar su recepción." />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="overflow-x-auto"><table className="w-full min-w-[940px] text-left">
            <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]"><tr><th className="px-5 py-3">Periodo</th><th className="px-4 py-3">Bruto</th><th className="px-4 py-3">Neto</th><th className="px-4 py-3">Firma</th><th className="px-5 py-3 text-right">Documento</th></tr></thead>
            <tbody className="divide-y divide-[#E3E2EC]">{payrolls.map((p:any)=><tr key={p.id} className="crm-table-row">
              <td className="px-5 py-3.5"><div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700"><WalletCards size={15}/></span><div><p className="text-xs font-bold text-[#111116]">{MONTHS[p.period_month-1]} {p.period_year}</p><p className="text-[10px] text-[#8A8996]">Nómina mensual</p></div></div></td>
              <td className="px-4 py-3.5 text-xs text-[#55545F]">{new Intl.NumberFormat("es-ES",{style:"currency",currency:p.currency||"EUR"}).format(Number(p.gross_amount||0))}</td>
              <td className="px-4 py-3.5 text-xs font-bold text-[#111116]">{new Intl.NumberFormat("es-ES",{style:"currency",currency:p.currency||"EUR"}).format(Number(p.net_amount||0))}</td>
              <td className="px-4 py-3.5">{p.signed_at ? <div className="flex flex-col items-start gap-1.5"><div className="inline-flex items-center gap-2 rounded-xl bg-success-50 px-2.5 py-1.5 text-[9px] font-bold text-success-700"><CheckCircle2 size={11}/> Firmada {new Date(p.signed_at).toLocaleDateString("es-ES")}</div>{p.signature_signed_url && <a href={p.signature_signed_url} target="_blank" rel="noreferrer" className="text-[9px] font-bold text-[#55545F] underline hover:text-[#111116]">Ver firma utilizada</a>}</div> : hasSignature ? <form action={signPayrollAction.bind(null,p.id)}><SubmitButton pendingText="Firmando…" className="min-h-9 px-3"><PenLine size={11}/> Firmar recepción</SubmitButton></form> : <Link href="/me#firma" className="inline-flex items-center gap-1.5 rounded-lg bg-attention-50 px-2.5 py-1.5 text-[9px] font-bold text-attention-700"><PenLine size={11}/> Añadir firma</Link>}</td>
              <td className="px-5 py-3.5 text-right">{p.signed_url?<a href={p.signed_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-[#F4F4F8] px-2.5 py-1.5 text-[10px] font-bold text-[#55545F] hover:bg-brand-50 hover:text-brand-700"><ExternalLink size={12}/> Abrir PDF</a>:<span className="text-[10px] text-[#8A8996]">Sin archivo</span>}</td>
            </tr>)}</tbody>
          </table></div>
        </div>
      )}
      <p className="text-[9px] leading-4 text-[#8A8996]">La firma registra usuario, fecha/hora y una copia de la firma personal utilizada. No sustituye una firma electrónica cualificada cuando legalmente sea necesaria.</p>
    </div>
  );
}
