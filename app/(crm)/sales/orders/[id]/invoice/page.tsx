import { notFound, redirect } from "next/navigation";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { InvoiceFromOrderForm } from "@/components/sales/invoice-from-order-form";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { toInputDecimal } from "@/lib/sales/money";
import { addDaysToDate, madridToday } from "@/lib/sales/status";
import { getOrder } from "@/lib/services/sales/orders";
import { getCompanySettings } from "@/lib/services/sales/settings";

export default async function NewInvoiceFromOrderPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { permissions } = await requireSalesPermission();
  if (!permissions.canManageInvoices) redirect(`/sales/orders/${params.id}`);
  const [order, settings] = await Promise.all([getOrder(params.id), getCompanySettings()]);
  if (!order) notFound();
  if (order.status === "CANCELLED") redirect(`/sales/orders/${order.id}`);
  const pending = order.lines.filter((l) => l.remaining > 0);
  if (pending.length === 0) redirect(`/sales/orders/${order.id}?notice=invoiced`);

  const today = madridToday();

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Breadcrumbs
        items={[
          { label: "Pedidos", href: "/sales/orders" },
          { label: order.number, href: `/sales/orders/${order.id}` },
          { label: "Nueva factura" },
        ]}
      />
      <header>
        <p className="crm-kicker">Facturación</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Nueva factura del pedido {order.number}</h2>
        <p className="mt-1 text-xs text-[#55545F]">{order.customer_name || "—"} · Factura todo lo pendiente o solo una parte de cada línea.</p>
      </header>
      <InvoiceFromOrderForm
        orderId={order.id}
        currency={order.currency}
        lines={pending.map((l) => ({
          id: l.id,
          description: l.description,
          remaining: l.remaining,
          unitPrice: l.unit_price,
          discountPercent: l.discount_percent,
          taxRate: l.tax_rate,
          quantity: toInputDecimal(l.remaining),
        }))}
        issueDate={today}
        dueDate={addDaysToDate(today, settings.invoice_due_days)}
      />
    </div>
  );
}
