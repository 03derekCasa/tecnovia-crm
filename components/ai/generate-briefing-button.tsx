"use client";

import { useSalesMutation } from "@/components/sales/use-sales-mutation";

export function GenerateBriefingButton({ hasToday }: { hasToday: boolean }) {
  const { pending, run } = useSalesMutation();

  const generate = () =>
    run(async () => {
      const res = await fetch("/api/ai/daily-sales/run", { method: "POST" });
      if (res.ok) return { ok: true, message: "Briefing actualizado" };
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, message: body.error ?? "No se pudo generar el briefing." };
    });

  return (
    <button
      type="button"
      onClick={generate}
      disabled={pending}
      aria-busy={pending}
      className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white hover:bg-[#2a2a31] disabled:opacity-60"
    >
      {pending ? "Generando briefing..." : hasToday ? "Actualizar briefing" : "Generar briefing"}
    </button>
  );
}
