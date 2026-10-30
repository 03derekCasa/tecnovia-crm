"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, CheckCircle2, AlertCircle } from "lucide-react";
import { createOpportunityAction } from "@/app/(crm)/opportunities/actions";

const field = "h-9 w-full rounded-xl border border-[#D2D1DD] bg-white px-3 text-[11px] text-[#55545F] outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

type Contact = { id: string; first_name?: string | null; last_name?: string | null; email?: string | null };
type Company = { id: string; name: string };

export function OpportunityForm({ contacts, companies }: { contacts: Contact[]; companies: Company[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  async function submit(formData: FormData) {
    setFeedback(null);
    setPending(true);
    try {
      const result = await createOpportunityAction(formData);
      if (result.success) {
        formRef.current?.reset();
        setFeedback({ type: "success", message: result.message });
        // Refresca los Server Components. KanbanBoard sincroniza sus items al recibir los nuevos props.
        router.refresh();
      } else {
        setFeedback({ type: "error", message: result.message });
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="crm-card group rounded-2xl">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-bold text-[#111116]">
        <span className="inline-flex items-center gap-2"><Plus size={14} className="text-brand-600"/> Nueva oportunidad</span>
        <span className="text-[10px] font-medium text-[#8A8996] group-open:hidden">Abrir formulario</span>
      </summary>

      <form ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }} className="grid grid-cols-1 gap-3 border-t border-[#E3E2EC] p-4 md:grid-cols-2 xl:grid-cols-5">
        <div className="xl:col-span-2"><label className="mb-1 block text-[9px] font-bold text-[#55545F]">Título *</label><input name="title" required placeholder="Ej. Web corporativa ACME" className={field} disabled={pending}/></div>
        <div><label className="mb-1 block text-[9px] font-bold text-[#55545F]">Valor estimado</label><input name="value" type="number" min="0" step="0.01" placeholder="3500" className={field} disabled={pending}/></div>
        <div><label className="mb-1 block text-[9px] font-bold text-[#55545F]">Contacto</label><select name="contactId" className={field} disabled={pending}><option value="">Sin contacto</option>{contacts.map(c => <option key={c.id} value={c.id}>{`${c.first_name || ""} ${c.last_name || ""}`.trim() || c.email || "Contacto"}</option>)}</select></div>
        <div><label className="mb-1 block text-[9px] font-bold text-[#55545F]">Empresa</label><select name="companyId" className={field} disabled={pending}><option value="">Sin empresa</option>{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div className="md:col-span-2 xl:col-span-4"><label className="mb-1 block text-[9px] font-bold text-[#55545F]">Notas</label><input name="notes" placeholder="Contexto o próximos pasos…" className={field} disabled={pending}/></div>
        <button disabled={pending} className="inline-flex h-9 items-center justify-center gap-2 self-end rounded-xl bg-[#111116] px-4 text-[11px] font-semibold text-white transition hover:bg-[#2a2a31] disabled:cursor-not-allowed disabled:opacity-60"><Plus size={13}/>{pending ? "Creando…" : "Crear"}</button>

        {feedback && (
          <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-[10px] font-semibold md:col-span-2 xl:col-span-5 ${feedback.type === "success" ? "bg-success-50 text-success-700" : "bg-clay-50 text-clay-700"}`}>
            {feedback.type === "success" ? <CheckCircle2 size={13}/> : <AlertCircle size={13}/>} {feedback.message}
          </div>
        )}
      </form>
    </details>
  );
}
