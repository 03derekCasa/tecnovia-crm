"use client";

import { Download, Eye, FileText } from "lucide-react";
import { cancelInvoiceAction, voidPaymentAction } from "@/app/(crm)/sales/invoices/actions";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useSalesMutation } from "@/components/sales/use-sales-mutation";

const secondaryLink =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-[10px] border border-line-strong bg-white px-3 text-xs font-semibold text-secondary transition-all hover:bg-card hover:text-ink";

type Props = {
  invoiceId: string;
  number: string;
  isAdmin: boolean;
  cancelled: boolean;
  /** The invoice has payments that are not voided (SQL refuses to cancel it then). */
  hasActivePayments: boolean;
  /** Imported from a PDF: no order to return quantities to. */
  imported: boolean;
  /** Signed URL of the original PDF of an imported invoice; null when there is none or it could not be signed. */
  originalPdfUrl: string | null;
};

export function InvoiceActions({ invoiceId, number, isAdmin, cancelled, hasActivePayments, imported, originalPdfUrl }: Props) {
  const { pending, run } = useSalesMutation();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <a href={`/sales/invoices/${invoiceId}/pdf?inline=1`} target="_blank" rel="noopener noreferrer" className={secondaryLink}><Eye size={14} /> Vista previa PDF</a>
        <a href={`/sales/invoices/${invoiceId}/pdf`} className={secondaryLink}><Download size={14} /> Descargar PDF</a>
        {originalPdfUrl && (
          <a href={originalPdfUrl} target="_blank" rel="noopener noreferrer" className={secondaryLink}><FileText size={14} /> Descargar PDF original</a>
        )}
      </div>

      {isAdmin && !cancelled && (
        <section className="rounded-2xl border border-clay-100 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-xs font-bold text-ink">Zona de peligro</h3>
              <p id="cancel-invoice-help" className="mt-1 text-xs text-secondary">
                {hasActivePayments
                  ? "No se puede cancelar una factura con pagos registrados. Anula antes sus pagos."
                  : imported
                    ? "Una factura cancelada no se puede reabrir."
                    : "Una factura cancelada no se puede reabrir. Lo facturado vuelve a quedar pendiente en el pedido."}
              </p>
            </div>
            {hasActivePayments ? (
              <Button type="button" variant="danger" disabled aria-describedby="cancel-invoice-help">Cancelar factura</Button>
            ) : (
              <ConfirmDialog
                trigger={<Button type="button" variant="danger" disabled={pending}>Cancelar factura</Button>}
                title={`Cancelar factura ${number}`}
                description={
                  imported
                    ? "La factura quedará cancelada de forma definitiva. Se conserva para el historial."
                    : "La factura quedará cancelada de forma definitiva y sus cantidades volverán a estar pendientes de facturar en el pedido. Se conserva para el historial."
                }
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
  const { pending, run } = useSalesMutation();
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
