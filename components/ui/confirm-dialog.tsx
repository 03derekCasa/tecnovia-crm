"use client";
import { useId, useState, type ReactNode } from "react";
import { AlertTriangle, Check, X } from "lucide-react";
import { Button } from "./button";

export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel = "Eliminar",
  confirmVariant = "danger",
  reasonLabel,
  reasonRequired = false,
  reasonMaxLength = 500,
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmVariant?: "danger" | "accent";
  /** Shows a reason textarea with this label; its trimmed text is passed to onConfirm. */
  reasonLabel?: string;
  reasonRequired?: boolean;
  reasonMaxLength?: number;
  /** Returning false (or throwing) keeps the dialog open with the typed reason, so the user can retry. */
  onConfirm: (reason: string) => void | boolean | Promise<void | boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const reasonId = `${id}-reason`;
  const missingReason = Boolean(reasonLabel) && reasonRequired && reason.trim() === "";

  function close() {
    setOpen(false);
    setReason("");
    setError(null);
  }

  async function confirm() {
    setLoading(true);
    setError(null);
    try {
      const result = await onConfirm(reason.trim());
      if (result !== false) close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar la acción.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#111116]/30 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className="w-full max-w-md rounded-2xl border border-[#D2D1DD] bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              {confirmVariant === "accent"
                ? <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><Check size={18} /></span>
                : <span className="grid h-10 w-10 place-items-center rounded-xl bg-clay-50 text-clay-700"><AlertTriangle size={18} /></span>}
              <button onClick={close} className="rounded-lg p-1.5 text-[#8A8996] hover:bg-[#F4F4F8] hover:text-[#111116]" aria-label="Cerrar"><X size={16} /></button>
            </div>
            <h3 id="confirm-title" className="mt-4 text-base font-bold text-[#111116]">{title}</h3>
            <p className="mt-1.5 text-xs leading-5 text-[#55545F]">{description}</p>
            {reasonLabel && (
              <div className="mt-4">
                <label htmlFor={reasonId} className={`crm-label${reasonRequired ? " crm-label-required" : ""}`}>{reasonLabel}</label>
                <textarea
                  id={reasonId}
                  rows={3}
                  maxLength={reasonMaxLength}
                  required={reasonRequired}
                  value={reason}
                  disabled={loading}
                  onChange={(e) => setReason(e.target.value)}
                  aria-describedby={`${reasonId}-help`}
                  className="crm-field"
                />
                <p id={`${reasonId}-help`} className="crm-help">
                  {reasonRequired ? "Obligatorio para confirmar. Queda guardado en el historial." : "Opcional. Queda guardado en el historial."}
                </p>
              </div>
            )}
            {error && <p role="alert" className="crm-error mt-3">{error}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={close}>Cancelar</Button>
              <Button variant={confirmVariant} size="sm" disabled={loading || missingReason} onClick={confirm}>
                {loading ? "Procesando…" : confirmLabel}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
