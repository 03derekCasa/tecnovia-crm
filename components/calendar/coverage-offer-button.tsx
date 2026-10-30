"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { HandHeart, CheckCircle2, AlertCircle } from "lucide-react";
import { offerCoverageAction } from "@/app/(crm)/calendar/actions";

export function CoverageOfferButton({ absenceId }: { absenceId: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  async function submit(formData: FormData) {
    setFeedback(null);
    setPending(true);
    try {
      const result = await offerCoverageAction(absenceId, formData);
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

  if (!open) {
    return <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 px-2.5 py-1.5 text-[9px] font-bold text-brand-700 transition hover:bg-brand-100"><HandHeart size={11}/> Me ofrezco</button>;
  }

  return (
    <form ref={formRef} onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }} className="mt-2 space-y-2 rounded-xl border border-brand-100 bg-brand-50/50 p-2.5">
      <div><label htmlFor={`coverage-message-${absenceId}`} className="crm-label">Mensaje para tu compañero <span className="font-medium text-[#8A8996]">(opcional)</span></label><input id={`coverage-message-${absenceId}`} name="message" maxLength={300} placeholder="Ej. Puedo cubrir tu turno de mañana" className="crm-field min-h-9 bg-white text-[10px]" disabled={pending}/></div>
      <div className="flex gap-2">
        <button disabled={pending} className="rounded-lg bg-brand-700 px-2.5 py-1.5 text-[9px] font-bold text-white disabled:opacity-60">{pending ? "Enviando…" : "Confirmar cobertura"}</button>
        <button type="button" onClick={() => { setOpen(false); setFeedback(null); }} className="rounded-lg px-2.5 py-1.5 text-[9px] font-bold text-[#55545F] hover:bg-white">Cancelar</button>
      </div>
      {feedback && <p className={`flex items-center gap-1.5 text-[9px] font-semibold ${feedback.type === "success" ? "text-success-700" : "text-clay-700"}`}>{feedback.type === "success" ? <CheckCircle2 size={11}/> : <AlertCircle size={11}/>} {feedback.message}</p>}
    </form>
  );
}
