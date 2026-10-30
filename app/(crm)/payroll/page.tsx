import { WalletCards, ExternalLink, Plus, CheckCircle2 } from "lucide-react";
import { listPayrollsForAdmin } from "@/lib/services/hr";
import { listEmployees } from "@/lib/services/people";
import { createAdminClient } from "@/lib/supabase/admin";
import { savePayrollAction } from "./actions";
import { SearchSelect } from "@/components/forms/search-select";
import { SubmitButton } from "@/components/forms/submit-button";
import { EmptyState } from "@/components/ui/empty-state";
import { PayrollEditDialog } from "@/components/payroll/payroll-edit-dialog";

const MONTHS = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];

export default async function PayrollPage() {
  const [payrolls, employees] = await Promise.all([listPayrollsForAdmin(), listEmployees()]);
  const admin = createAdminClient();
  const rows = await Promise.all(payrolls.map(async (p:any)=>{
    let signedUrl = p.file_url || null;
    if (p.storage_path) {
      const { data } = await admin.storage.from("payslips").createSignedUrl(p.storage_path, 60 * 15);
      signedUrl = data?.signedUrl || signedUrl;
    }
    let signatureSignedUrl = null;
    if (p.signature_storage_path) {
      const { data } = await admin.storage.from("signatures").createSignedUrl(p.signature_storage_path, 60 * 15);
      signatureSignedUrl = data?.signedUrl || null;
    }
    return { ...p, signed_url: signedUrl, signature_signed_url: signatureSignedUrl };
  }));
  const employeeOptions = employees.map((e:any)=>({ value:e.id, label:[e.first_name,e.last_name].filter(Boolean).join(" ") || e.email, meta:e.job_title || e.email }));
  const publishedTotal = rows.reduce((sum:number,p:any)=>sum + Number(p.net_amount || 0),0);

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div><p className="crm-kicker">RRHH</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Nóminas</h2><p className="mt-1 text-xs text-[#55545F]">Publica, revisa y actualiza las nóminas del equipo.</p></div>
        <div className="rounded-xl bg-white px-3 py-2 text-[10px] text-[#55545F] shadow-sm ring-1 ring-[#E3E2EC]"><span>Total neto registrado </span><strong className="text-[#111116]">{new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"}).format(publishedTotal)}</strong></div>
      </header>

      <details className="crm-card group rounded-2xl">
        <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-xs font-bold text-[#111116]"><span className="inline-flex items-center gap-2"><Plus size={14} className="text-brand-700"/> Añadir o actualizar nómina</span><span className="text-[10px] font-medium text-[#8A8996] group-open:hidden">Por empleado y periodo</span></summary>
        <form action={savePayrollAction} encType="multipart/form-data" className="border-t border-[#E3E2EC] p-5 sm:p-6">
          <section className="crm-form-section">
            <h3 className="crm-form-title">Empleado y periodo</h3>
            <div className="mt-4 space-y-4">
              <SearchSelect name="employeeId" label="Empleado" required allowEmpty={false} options={employeeOptions} placeholder="Escribe un nombre…" />
              <div><label className="crm-label" htmlFor="payroll-year">Año</label><input id="payroll-year" name="year" type="number" min="2000" max="2200" defaultValue={new Date().getFullYear()} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="payroll-month">Mes</label><select id="payroll-month" name="month" defaultValue={new Date().getMonth()+1} className="crm-field">{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></div>
            </div>
          </section>
          <section className="crm-form-section">
            <h3 className="crm-form-title">Importes</h3>
            <div className="mt-4 space-y-4">
              <div><label className="crm-label" htmlFor="payroll-gross">Bruto</label><input id="payroll-gross" name="grossAmount" type="number" min="0" step="0.01" className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="payroll-net">Neto</label><input id="payroll-net" name="netAmount" type="number" min="0" step="0.01" className="crm-field"/></div>
            </div>
          </section>
          <section className="crm-form-section">
            <h3 className="crm-form-title">Documento</h3>
            <div className="mt-4 space-y-4">
              <div><label className="crm-label" htmlFor="payroll-file">PDF</label><input id="payroll-file" name="file" type="file" accept="application/pdf" className="block w-full rounded-[10px] border border-dashed border-[#D2D1DD] bg-[#F4F4F8] px-3 py-3 text-[10px] text-[#55545F]"/></div>
              <div><label className="crm-label" htmlFor="payroll-url">URL externa</label><input id="payroll-url" name="fileUrl" type="url" className="crm-field"/><p className="crm-help">Opcional si subes el PDF directamente.</p></div>
            </div>
          </section>
          <div className="mt-6 flex justify-end border-t border-[#E3E2EC] pt-5"><SubmitButton pendingText="Guardando nómina…"><Plus size={13}/> Guardar nómina</SubmitButton></div>
        </form>
      </details>

      {rows.length === 0 ? <EmptyState icon={<WalletCards size={20}/>} title="Todavía no hay nóminas" description="Publica la primera nómina de un empleado para empezar el histórico."/> : (
        <div className="crm-card rounded-2xl">
          <div className="flex items-center gap-2 border-b border-[#E3E2EC] px-5 py-4"><WalletCards size={15} className="text-brand-700"/><h3 className="text-sm font-bold text-[#111116]">Histórico de nóminas</h3></div>
          <div className="overflow-x-auto rounded-b-2xl"><table className="w-full min-w-[1020px] text-left"><thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]"><tr><th className="px-5 py-3">Empleado</th><th className="px-4 py-3">Periodo</th><th className="px-4 py-3">Bruto</th><th className="px-4 py-3">Neto</th><th className="px-4 py-3">Documento</th><th className="px-4 py-3">Firma</th><th className="px-5 py-3 text-right">Editar</th></tr></thead><tbody className="divide-y divide-[#E3E2EC]">{rows.map((p:any)=>{
            const employee = p.profiles;
            const employeeName=[employee?.first_name,employee?.last_name].filter(Boolean).join(" ") || employee?.email;
            return <tr key={p.id} className="crm-table-row"><td className="px-5 py-3.5"><p className="text-xs font-bold text-[#111116]">{employeeName}</p><p className="text-[10px] text-[#8A8996]">{employee?.job_title || "Empleado"}</p></td><td className="px-4 py-3.5 text-xs text-[#55545F]">{MONTHS[p.period_month-1]} {p.period_year}</td><td className="px-4 py-3.5 text-xs text-[#55545F]">{new Intl.NumberFormat("es-ES",{style:"currency",currency:p.currency||"EUR"}).format(Number(p.gross_amount||0))}</td><td className="px-4 py-3.5 text-xs font-bold text-[#111116]">{new Intl.NumberFormat("es-ES",{style:"currency",currency:p.currency||"EUR"}).format(Number(p.net_amount||0))}</td><td className="px-4 py-3.5">{p.signed_url?<a href={p.signed_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[10px] font-bold text-brand-700 hover:underline"><ExternalLink size={12}/> Abrir PDF</a>:<span className="text-[10px] text-[#8A8996]">Sin archivo</span>}</td><td className="px-4 py-3.5">{p.signed_at ? <div className="flex flex-col items-start gap-1"><span className="inline-flex items-center gap-1.5 rounded-full bg-success-50 px-2 py-1 text-[9px] font-bold text-success-700"><CheckCircle2 size={10}/> Firmada</span>{p.signature_signed_url && <a href={p.signature_signed_url} target="_blank" rel="noreferrer" className="text-[9px] font-bold text-[#55545F] underline">Ver firma</a>}</div> : <span className="text-[10px] text-[#8A8996]">Pendiente</span>}</td><td className="px-5 py-3.5 text-right"><PayrollEditDialog employeeName={employeeName}><form action={savePayrollAction} encType="multipart/form-data" className="space-y-4"><input type="hidden" name="id" value={p.id}/><input type="hidden" name="employeeId" value={p.employee_id}/><div><label className="crm-label">Año</label><input name="year" type="number" defaultValue={p.period_year} className="crm-field"/></div><div><label className="crm-label">Mes</label><select name="month" defaultValue={p.period_month} className="crm-field">{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></div><div><label className="crm-label">Bruto</label><input name="grossAmount" type="number" step="0.01" defaultValue={p.gross_amount} className="crm-field"/></div><div><label className="crm-label">Neto</label><input name="netAmount" type="number" step="0.01" defaultValue={p.net_amount} className="crm-field"/></div><div><label className="crm-label">URL externa</label><input name="fileUrl" defaultValue={p.file_url||""} className="crm-field"/></div><div><label className="crm-label">Reemplazar PDF</label><input name="file" type="file" accept="application/pdf" className="block w-full rounded-[10px] border border-dashed border-[#D2D1DD] bg-[#F4F4F8] px-3 py-3 text-[10px] text-[#55545F]"/></div><div className="flex justify-end border-t border-[#E3E2EC] pt-4"><SubmitButton pendingText="Guardando cambios…">Guardar cambios</SubmitButton></div></form></PayrollEditDialog></td></tr>;
          })}</tbody></table></div>
        </div>
      )}
    </div>
  );
}
