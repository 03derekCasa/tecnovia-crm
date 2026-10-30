"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, CheckCircle2, AlertCircle } from "lucide-react";
import { createAbsenceAction } from "@/app/(crm)/calendar/actions";

const field = "h-10 w-full rounded-xl border border-[#D2D1DD] bg-white px-3 text-xs text-[#55545F] outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100";
const TYPE_LABELS: Record<string, string> = {
  VACATION: "Vacaciones",
  PERSONAL: "Asunto personal",
  MEDICAL: "Médica",
  REMOTE: "Teletrabajo",
  OTHER: "Otra",
};

export function AbsenceRequestForm({ openByDefault = false }: { openByDefault?: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  async function submit(formData: FormData) {
    setFeedback(null);
    setPending(true);
    try {
      const result = await createAbsenceAction(formData);
      if (result.success) {
        formRef.current?.reset();
        setFeedback({ type: "success", message: result.message });
        router.refresh();
      } else {
        setFeedback({ type: "error", message: result.message });
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="crm-card group rounded-2xl" open={openByDefault}>
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-bold text-[#111116]">
        <span className="inline-flex items-center gap-2"><Plus size={14} className="text-brand-600"/> Solicitar ausencia</span>
        <span className="text-[10px] font-medium text-[#8A8996] group-open:hidden">Permiso o ausencia</span>
      </summary>

      <form ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }} className="space-y-3 border-t border-[#E3E2EC] p-4">
        <div>
          <label className="crm-label" htmlFor="absence-type">Tipo</label>
          <select id="absence-type" name="type" className={field} disabled={pending}>
            {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>

        <div><label className="crm-label crm-label-required" htmlFor="absence-start">Desde</label><input id="absence-start" type="date" name="startDate" required className={field} disabled={pending}/></div>
        <div><label className="crm-label crm-label-required" htmlFor="absence-end">Hasta</label><input id="absence-end" type="date" name="endDate" required className={field} disabled={pending}/></div>

        <div>
          <label className="crm-label" htmlFor="absence-reason">Motivo</label>
          <textarea id="absence-reason" name="reason" rows={3} disabled={pending} className="w-full rounded-xl border border-[#D2D1DD] px-3 py-2 text-xs outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100"/>
        </div>

        <div className="rounded-xl border border-brand-100 bg-brand-50/60 px-3 py-2.5 text-[10px] leading-4 text-brand-800">
          No eliges quién te cubre. Tu ausencia aparecerá al equipo y cualquier compañero disponible podrá ofrecerse voluntariamente.
        </div>

        <button disabled={pending} className="w-full rounded-xl bg-[#111116] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#2a2a31] disabled:cursor-not-allowed disabled:opacity-60">
          {pending ? "Enviando…" : "Enviar solicitud"}
        </button>

        {feedback && (
          <div className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-[10px] font-semibold ${feedback.type === "success" ? "bg-success-50 text-success-700" : "bg-clay-50 text-clay-700"}`}>
            {feedback.type === "success" ? <CheckCircle2 size={13} className="mt-0.5 shrink-0"/> : <AlertCircle size={13} className="mt-0.5 shrink-0"/>}
            <span>{feedback.message}</span>
          </div>
        )}
      </form>
    </details>
  );
}
