"use client";

import Link from "next/link";
import { FilePlus2 } from "lucide-react";
import { setOrderStatusAction } from "@/app/(crm)/sales/orders/actions";
import { useSalesMutation } from "@/components/sales/use-sales-mutation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { nextOrderStatuses } from "@/lib/sales/status";
import type { SalesOrderStatus } from "@/lib/sales/types";

type Props = {
  orderId: string;
  status: SalesOrderStatus;
  deliveredAt: string | null;
  canManageInvoices: boolean;
  /** Some line still has quantity to invoice. */
  hasRemaining: boolean;
  /** Invoices of the order; null when the user cannot read them. */
  invoices: { id: string; number: string }[] | null;
};

const STEP_LABELS: Partial<Record<SalesOrderStatus, string>> = {
  PROCESSING: "Pasar a preparación",
  READY: "Marcar como listo",
  DELIVERED: "Marcar como entregado",
};

const linkClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded-[10px] px-3 text-xs font-semibold transition-all";

export function OrderActions({ orderId, status, deliveredAt, canManageInvoices, hasRemaining, invoices }: Props) {
  const { pending, run } = useSalesMutation();
  const setStatus = (next: SalesOrderStatus, reason?: string) => run(() => setOrderStatusAction(orderId, next, reason));

  const steps = nextOrderStatuses(status, deliveredAt);
  const cancelled = status === "CANCELLED";
  // SQL refuses to cancel an order with active invoices; invoiced quantities exist exactly while it is (partially) invoiced.
  const cancellable = !cancelled && status !== "PARTIALLY_INVOICED" && status !== "INVOICED";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {steps.map((step) => (
          <Button key={step} size="sm" variant={step === steps[0] ? "primary" : "secondary"} disabled={pending} onClick={() => setStatus(step)}>
            {STEP_LABELS[step]}
          </Button>
        ))}
        {!cancelled && canManageInvoices && hasRemaining && (
          <Link href={`/sales/orders/${orderId}/invoice`} className={`${linkClass} bg-[#111116] text-white hover:bg-[#2a2a31]`}>
            <FilePlus2 size={14} /> Crear factura
          </Link>
        )}
        {!hasRemaining && (
          <p className="flex flex-wrap items-center gap-x-2 text-xs font-semibold text-[#55545F]">
            Pedido totalmente facturado
            {invoices?.map((invoice) => (
              <Link key={invoice.id} href={`/sales/invoices/${invoice.id}`} className="font-bold text-[#111116] hover:underline">{invoice.number}</Link>
            ))}
          </p>
        )}
      </div>

      {cancellable && (
        <section className="rounded-2xl border border-clay-100 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-xs font-bold text-[#111116]">Zona de peligro</h3>
              <p className="mt-1 text-xs text-[#55545F]">Un pedido cancelado no se puede reabrir ni facturar.</p>
            </div>
            <ConfirmDialog
              trigger={<Button type="button" variant="danger" disabled={pending}>Cancelar pedido</Button>}
              title="Cancelar pedido"
              description={
                deliveredAt
                  ? "El pedido quedará cancelado de forma definitiva y el stock entregado se repondrá. Se conserva para el historial."
                  : "El pedido quedará cancelado de forma definitiva. Se conserva para el historial."
              }
              confirmLabel="Cancelar pedido"
              reasonLabel="Motivo de la cancelación"
              onConfirm={(reason) => setStatus("CANCELLED", reason)}
            />
          </div>
        </section>
      )}
    </div>
  );
}
