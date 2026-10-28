"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Eye, Pencil } from "lucide-react";
import { confirmQuoteAction, setQuoteStatusAction } from "@/app/(crm)/sales/quotes/actions";
import { useSalesMutation } from "@/components/sales/use-sales-mutation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { QuoteStatus } from "@/lib/sales/types";

type Props = {
  quoteId: string;
  /** Effective status (a SENT quote past its validity is EXPIRED). */
  status: QuoteStatus;
  order: { id: string; number: string } | null;
  /** «Válido hasta» is before the Madrid business date. */
  pastValidity: boolean;
};

const linkClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded-[10px] px-3 text-xs font-semibold transition-all";
const secondaryLink = `${linkClass} border border-[#D2D1DD] bg-white text-[#55545F] hover:bg-[#F4F4F8] hover:text-[#111116]`;

export function QuoteActions({ quoteId, status, order, pastValidity }: Props) {
  const router = useRouter();
  const { pending, run } = useSalesMutation();

  const setStatus = (next: QuoteStatus, reason?: string) => run(() => setQuoteStatusAction(quoteId, next, reason));
  // Navigating to the new order: the button stays pending until that page replaces this one.
  const confirm = () =>
    run(() => confirmQuoteAction(quoteId), { onSuccess: (result) => router.push(`/sales/orders/${result.data!.orderId}`) });
  // A draft reopened from an expired quote would be sent already expired.
  const sendBlocked = status === "DRAFT" && pastValidity;
  // SQL refuses to cancel a quote that already has an order.
  const cancellable = !order && (status === "DRAFT" || status === "SENT" || status === "EXPIRED" || status === "ACCEPTED");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {status === "DRAFT" && (
          <>
            <Link href={`/sales/quotes/${quoteId}?edit=1`} className={secondaryLink}><Pencil size={14} /> Editar</Link>
            <Button size="sm" disabled={pending || sendBlocked} aria-describedby={sendBlocked ? "quote-send-help" : undefined} onClick={() => setStatus("SENT")}>
              Marcar como enviado
            </Button>
            {sendBlocked && (
              <p id="quote-send-help" className="text-xs font-semibold text-[#55545F]">Actualiza «Válido hasta» antes de enviarlo.</p>
            )}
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
        <section className="rounded-2xl border border-clay-100 bg-white p-5">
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
              reasonLabel="Motivo de la cancelación"
              onConfirm={(reason) => setStatus("CANCELLED", reason)}
            />
          </div>
        </section>
      )}
    </div>
  );
}
