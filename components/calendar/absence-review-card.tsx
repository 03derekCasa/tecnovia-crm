"use client";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, HandHeart, UserRound, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { reviewAbsenceAction } from "@/app/(crm)/calendar/actions";

export type AbsenceReviewItem = {
  id: string;
  name: string;
  own: boolean;
  typeLabel: string;
  startLabel: string;
  endLabel: string;
  days: number;
  reason: string | null;
  pastStart: boolean;
  overlapNames: string[];
  coverage: { offers: number; accepted: boolean };
};

function coverageText({ offers, accepted }: AbsenceReviewItem["coverage"]) {
  if (accepted) return "Cobertura aceptada";
  if (offers === 0) return "Sin ofertas de cobertura";
  return `${offers} ${offers === 1 ? "oferta" : "ofertas"} de cobertura`;
}

export function AbsenceReviewCard({ item }: { item: AbsenceReviewItem }) {
  const router = useRouter();

  async function review(decision: "APPROVED" | "REJECTED", notes: string) {
    const result = await reviewAbsenceAction(item.id, decision, notes);
    if (!result.success) throw new Error(result.message);
    router.refresh();
  }

  return (
    <article className="rounded-xl border border-line-strong bg-white p-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-bold text-ink">{item.name}</p>
            {item.own && (
              <span className="inline-flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-[10px] font-bold text-secondary">
                <UserRound size={11} aria-hidden="true" /> Tu solicitud
              </span>
            )}
            {item.pastStart && (
              <span className="inline-flex items-center gap-1 rounded-full bg-attention-50 px-2 py-0.5 text-[10px] font-bold text-attention-700">
                <AlertTriangle size={11} aria-hidden="true" /> Fecha pasada
              </span>
            )}
          </div>
          <p className="text-xs text-secondary">
            {item.typeLabel} · {item.startLabel} → {item.endLabel} · {item.days} {item.days === 1 ? "día laborable" : "días laborables"}
          </p>
          {item.reason && <p className="text-xs text-secondary">“{item.reason}”</p>}
          <p className="flex items-start gap-1.5 text-[11px] text-secondary">
            <Users size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
            {item.overlapNames.length > 0 ? `También ausentes: ${item.overlapNames.join(", ")}` : "Nadie más ausente esas fechas"}
          </p>
          <p className="flex items-center gap-1.5 text-[11px] text-secondary">
            <HandHeart size={12} className="shrink-0" aria-hidden="true" />
            {coverageText(item.coverage)}
          </p>
        </div>

        <div className="flex shrink-0 gap-2">
          <ConfirmDialog
            trigger={<Button variant="accent" size="sm"><Check size={13} aria-hidden="true" /> Aprobar</Button>}
            title="Aprobar ausencia"
            description={item.own ? `Se aprobará tu ausencia (${item.startLabel} → ${item.endLabel}).` : `Se aprobará la ausencia de ${item.name} (${item.startLabel} → ${item.endLabel}).`}
            confirmLabel="Aprobar"
            confirmVariant="accent"
            reasonLabel="Nota (opcional)"
            onConfirm={(notes) => review("APPROVED", notes)}
          />
          <ConfirmDialog
            trigger={<Button variant="secondary" size="sm"><X size={13} aria-hidden="true" /> Rechazar</Button>}
            title="Rechazar ausencia"
            description={`${item.own ? "Se rechazará tu ausencia." : `Se rechazará la ausencia de ${item.name}.`} El motivo quedará visible para el empleado.`}
            confirmLabel="Rechazar"
            reasonLabel="Motivo del rechazo"
            reasonRequired
            onConfirm={(notes) => review("REJECTED", notes)}
          />
        </div>
      </div>
    </article>
  );
}
