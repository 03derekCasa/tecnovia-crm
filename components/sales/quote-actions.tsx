"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Eye, Pencil } from "lucide-react";
import { confirmQuoteAction, setQuoteStatusAction } from "@/app/(crm)/sales/quotes/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { ActionResult, QuoteStatus } from "@/lib/sales/types";

type Props = {
  quoteId: string;
  /** Effective status (a SENT quote past its validity is EXPIRED). */
  status: QuoteStatus;
  order: { id: string; number: string } | null;
};

const linkClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded-[10px] px-3 text-xs font-semibold transition-all";
const secondaryLink = `${linkClass} border border-[#D2D1DD] bg-white text-[#55545F] hover:bg-[#F4F4F8] hover:text-[#111116]`;

export function QuoteActions({ quoteId, status, order }: Props) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  // router.refresh() is a synchronous router update, so a transition does track it.
  const [refreshing, startRefresh] = useTransition();
  const pending = running || refreshing;

  // React 18.3 does not track async transitions, so the action itself uses a manual flag.
  async function run<T>(action: () => Promise<ActionResult<T>>, onSuccess?: (result: ActionResult<T> & { ok: true }) => void) {
    if (pending) return;
    setRunning(true);
    try {
      const result = await action();
      if (!result.ok) {
        toast.error(result.message);
        setRunning(false);
        return;
      }
      toast.success(`✓ ${result.message}`);
      if (onSuccess) {
        // Navigating away: stay pending until the next page replaces this one.
        onSuccess(result);
        return;
      }
      startRefresh(() => {
        setRunning(false);
        router.refresh();
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo completar la acción.");
      setRunning(false);
    }
  }

  const setStatus = (next: QuoteStatus) => run(() => setQuoteStatusAction(quoteId, next));
  const confirm = () => run(() => confirmQuoteAction(quoteId), (result) => router.push(`/sales/orders/${result.data!.orderId}`));
  // SQL refuses to cancel a quote that already has an order.
  const cancellable = !order && (status === "DRAFT" || status === "SENT" || status === "EXPIRED" || status === "ACCEPTED");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {status === "DRAFT" && (
          <>
            <Link href={`/sales/quotes/${quoteId}?edit=1`} className={secondaryLink}><Pencil size={14} /> Editar</Link>
            <Button size="sm" disabled={pending} onClick={() => setStatus("SENT")}>Marcar como enviado</Button>
          </>
        )}
        {(status === "SENT" || status === "EXPIRED") && (
          <>
            {/* Expired quotes can no longer be accepted; they can be rejected or reopened as a draft. */}
            {status === "SENT" && <Button size="sm" disabled={pending} onClick={() => setStatus("ACCEPTED")}>Aceptar</Button>}
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => setStatus("REJECTED")}>Rechazar</Button>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => setStatus("DRAFT")}>Volver a borrador</Button>
          </>
        )}
        {order ? (
          <Link href={`/sales/orders/${order.id}`} className={`${linkClass} bg-[#111116] text-white hover:bg-[#2a2a31]`}>Ver pedido {order.number}</Link>
        ) : (
          status === "ACCEPTED" && (
            <Button size="sm" disabled={pending} aria-busy={pending} onClick={confirm}>{pending ? "Confirmando…" : "Confirmar venta"}</Button>
          )
        )}
        <a href={`/sales/quotes/${quoteId}/pdf?inline=1`} target="_blank" rel="noopener noreferrer" className={secondaryLink}><Eye size={14} /> Vista previa PDF</a>
        <a href={`/sales/quotes/${quoteId}/pdf`} className={secondaryLink}><Download size={14} /> Descargar PDF</a>
      </div>

      {cancellable && (
        <section className="rounded-2xl border border-clay-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-xs font-bold text-[#111116]">Zona de peligro</h3>
              <p className="mt-1 text-xs text-[#55545F]">Un presupuesto cancelado no se puede reabrir ni convertir en pedido.</p>
            </div>
            <ConfirmDialog
              trigger={<Button type="button" variant="danger" disabled={pending}>Cancelar presupuesto</Button>}
              title="Cancelar presupuesto"
              description="El presupuesto quedará cancelado de forma definitiva. Se conserva para el historial."
              confirmLabel="Cancelar presupuesto"
              onConfirm={() => setStatus("CANCELLED")}
            />
          </div>
        </section>
      )}
    </div>
  );
}
