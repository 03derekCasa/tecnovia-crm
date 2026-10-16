"use client";
import { AlertTriangle, RotateCcw, LayoutDashboard } from "lucide-react";

export default function CrmError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-2xl py-16">
      <section className="crm-card rounded-2xl p-6 sm:p-8">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-clay-50 text-clay-700"><AlertTriangle size={19}/></span>
        <h2 className="mt-5 text-xl font-bold tracking-[-.03em] text-[#111116]">No hemos podido cargar esta sección</h2>
        <p className="mt-2 text-sm leading-6 text-[#55545F]">Reintenta la operación. Si el problema continúa, revisa la configuración de Supabase o los registros del servidor.</p>
        <div className="mt-5 rounded-xl bg-[#F4F4F8] px-3 py-2.5 text-[10px] leading-5 text-[#55545F]">
          <strong>Detalle:</strong> {error.message || "Error inesperado"}{error.digest ? ` · Código ${error.digest}` : ""}
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <button onClick={reset} className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white hover:bg-[#2a2a31]"><RotateCcw size={14}/> Reintentar</button>
          <a href="/dashboard" className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-[#D2D1DD] bg-white px-4 text-xs font-bold text-[#55545F] hover:bg-[#F4F4F8]"><LayoutDashboard size={14}/> Ir al resumen</a>
        </div>
      </section>
    </div>
  );
}
