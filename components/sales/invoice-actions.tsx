"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Eye } from "lucide-react";
import { cancelInvoiceAction, voidPaymentAction } from "@/app/(crm)/sales/invoices/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { ActionResult } from "@/lib/sales/types";

const secondaryLink =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-[10px] border border-[#D2D1DD] bg-white px-3 text-xs font-semibold text-[#55545F] transition-all hover:bg-[#F4F4F8] hover:text-[#111116]";

/** Runs an invoice mutation: toast, then refresh. Pending covers the action and the refresh. */
function useInvoiceMutation() {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  // router.refresh() is a synchronous router update, so a transition does track it.
  const [refreshing, startRefresh] = useTransition();
  const pending = running || refreshing;

  // React 18.3 does not track async transitions, so the action itself uses a manual flag.
  async function run(action: () => Promise<ActionResult>) {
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
      startRefresh(() => {
        setRunning(false);
        router.refresh();
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo completar la acción.");
      setRunning(false);
    }
  }

  return { pending, run };
}

type Props = {
  invoiceId: string;
  number: string;
  isAdmin: boolean;
  cancelled: boolean;
  /** The invoice has payments that are not voided (SQL refuses to cancel it then). */
  hasActivePayments: boolean;
};

export function InvoiceActions({ invoiceId, number, isAdmin, cancelled, hasActivePayments }: Props) {
  const { pending, run } = useInvoiceMutation();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <a href={`/sales/invoices/${invoiceId}/pdf?inline=1`} target="_blank" rel="noopener noreferrer" className={secondaryLink}><Eye size={14} /> Vista previa PDF</a>
        <a href={`/sales/invoices/${invoiceId}/pdf`} className={secondaryLink}><Download size={14} /> Descargar PDF</a>
      </div>

      {isAdmin && !cancelled && (
        <section className="rounded-2xl border border-clay-100 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-xs font-bold text-[#111116]">Zona de peligro</h3>
              <p id="cancel-invoice-help" className="mt-1 text-xs text-[#55545F]">
                {hasActivePayments
                  ? "No se puede cancelar una factura con pagos registrados. Anula antes sus pagos."
                  : "Una factura cancelada no se puede reabrir. Lo facturado vuelve a quedar pendiente en el pedido."}
              </p>
            </div>
            {hasActivePayments ? (
              <Button type="button" variant="danger" disabled aria-describedby="cancel-invoice-help">Cancelar factura</Button>
            ) : (
              <ConfirmDialog
                trigger={<Button type="button" variant="danger" disabled={pending}>Cancelar factura</Button>}
                title={`Cancelar factura ${number}`}
                description="La factura quedará cancelada de forma definitiva y sus cantidades volverán a estar pendientes de facturar en el pedido. Se conserva para el historial."
                confirmLabel="Cancelar factura"
                reasonLabel="Motivo de la cancelación"
                reasonRequired
                onConfirm={(reason) => run(() => cancelInvoiceAction(invoiceId, reason))}
              />
            )}
          </div>
        </section>
      )}
    </div>
  );
}

export function VoidPaymentButton({ invoiceId, paymentId, label }: { invoiceId: string; paymentId: string; label: string }) {
  const { pending, run } = useInvoiceMutation();
  return (
    <ConfirmDialog
      trigger={<Button type="button" size="sm" variant="secondary" disabled={pending}>Anular</Button>}
      title="Anular pago"
      description={`El pago de ${label} se conservará tachado en el historial y el importe volverá a quedar pendiente.`}
      confirmLabel="Anular pago"
      reasonLabel="Motivo de la anulación"
      reasonRequired
      onConfirm={(reason) => run(() => voidPaymentAction(invoiceId, paymentId, reason))}
    />
  );
}
