"use client";
import { useState, type ReactNode } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "./button";

export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel = "Eliminar",
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  return (
    <>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#111116]/30 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
          <div className="w-full max-w-md rounded-2xl border border-[#D2D1DD] bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-clay-50 text-clay-700"><AlertTriangle size={18} /></span>
              <button onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-[#8A8996] hover:bg-[#F4F4F8] hover:text-[#111116]" aria-label="Cerrar"><X size={16} /></button>
            </div>
            <h3 id="confirm-title" className="mt-4 text-base font-bold text-[#111116]">{title}</h3>
            <p className="mt-1.5 text-xs leading-5 text-[#55545F]">{description}</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button variant="danger" size="sm" disabled={loading} onClick={async () => { setLoading(true); await onConfirm(); setLoading(false); setOpen(false); }}>
                {loading ? "Procesando…" : confirmLabel}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
