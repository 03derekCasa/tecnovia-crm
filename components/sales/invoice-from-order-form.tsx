"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import { toast } from "sonner";
import { LoaderCircle } from "lucide-react";
import { createInvoiceFromOrderAction } from "@/app/(crm)/sales/orders/actions";
import { DocumentTotals } from "@/components/sales/document-totals";
import { Button } from "@/components/ui/button";
import { computeLine, computeTotals, formatMoney, formatQuantity, parseDecimal } from "@/lib/sales/money";

export type InvoiceFormLine = {
  id: string;
  description: string;
  remaining: number;
  unitPrice: number;
  discountPercent: number;
  taxRate: number;
  /** Quantity to invoice as typed (Spanish comma allowed). */
  quantity: string;
};

type Props = {
  orderId: string;
  currency: string;
  /** Order lines with something left to invoice, preloaded with their remaining quantity. */
  lines: InvoiceFormLine[];
  issueDate: string;
  dueDate: string;
};

const lineInput = (line: InvoiceFormLine) => ({
  quantity: parseDecimal(line.quantity) ?? "0",
  unitPrice: line.unitPrice,
  discountPercent: line.discountPercent,
  taxRate: line.taxRate,
});

export function InvoiceFromOrderForm({ orderId, currency, lines: initialLines, issueDate, dueDate }: Props) {
  const router = useRouter();
  // One idempotency key per mounted form: a double submit or retry returns the same invoice.
  const [requestId] = useState(() => crypto.randomUUID());
  const [lines, setLines] = useState(initialLines);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const totals = computeTotals(lines.map(lineInput));

  const setQuantity = (id: string, quantity: string) =>
    setLines((current) => current.map((l) => (l.id === id ? { ...l, quantity } : l)));

  // The pending flag is managed by hand: on success it stays set until the navigation replaces this form.
  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");

    // The remaining quantity is known here, so each line reports its own excess; the server checks it again.
    const tooMuch: Record<string, string> = {};
    lines.forEach((l, index) => {
      const parsed = parseDecimal(l.quantity);
      if (parsed !== null && new Decimal(parsed).gt(l.remaining)) {
        tooMuch[`lines.${index}.quantity`] = `Máximo ${formatQuantity(l.remaining)}`;
      }
    });
    if (Object.keys(tooMuch).length > 0) {
      setErrors(tooMuch);
      toast.error("Revisa los campos marcados.");
      return;
    }

    setPending(true);
    setErrors({});
    try {
      const result = await createInvoiceFromOrderAction({
        orderId,
        requestId,
        lines: lines.map((l) => ({ orderLineId: l.id, quantity: l.quantity.trim() || "0" })),
        issueDate: text("issueDate"),
        dueDate: text("dueDate"),
        notes: text("notes"),
      });
      if (!result.ok) {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.message);
        setPending(false);
        return;
      }
      toast.success(result.message);
      // Stays pending until the invoice replaces this form (the action already revalidated it).
      router.push(`/sales/invoices/${result.data!.invoiceId}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo emitir la factura.");
      setPending(false);
    }
  }

  const fieldError = (name: string) =>
    errors[name] && <p id={`invoice-${name}-error`} className="crm-error">{errors[name]}</p>;

  return (
    <form onSubmit={onSubmit} className="crm-card rounded-2xl p-5 sm:p-7">
      <section className="crm-form-section">
        <h3 className="crm-form-title">Líneas a facturar</h3>
        <p className="crm-form-copy">Cada línea se precarga con lo pendiente. Pon 0 para dejarla fuera de esta factura.</p>
        {errors.lines && <p className="crm-error mt-3">{errors.lines}</p>}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] sm:min-w-0 text-left">
            <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
              <tr>
                <th className="px-4 py-3">Descripción</th>
                <th className="px-3 py-3 text-right">Pendiente</th>
                <th className="px-3 py-3 text-right">Precio</th>
                <th className="px-3 py-3 text-right">IVA</th>
                <th className="w-24 px-2 py-3 text-right">A facturar</th>
                <th className="px-4 py-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E2EC]">
              {lines.map((line, index) => {
                const id = `invoice-line-${line.id}`;
                const error = errors[`lines.${index}.quantity`];
                return (
                  <tr key={line.id} className="align-top">
                    <td className="px-4 py-3 text-xs text-[#111116]">{line.description}</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-[#55545F]">{formatQuantity(line.remaining)}</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-[#55545F]">{formatMoney(line.unitPrice, currency)}</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-[#55545F]">{formatQuantity(line.taxRate)} %</td>
                    <td className="px-2 py-2">
                      <label htmlFor={id} className="sr-only">Cantidad a facturar de {line.description}</label>
                      <input
                        id={id}
                        type="text"
                        inputMode="decimal"
                        value={line.quantity}
                        disabled={pending}
                        onChange={(e) => setQuantity(line.id, e.target.value)}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? `${id}-error` : undefined}
                        className="crm-field text-right tabular-nums"
                      />
                      {error && <p id={`${id}-error`} className="crm-error text-right">{error}</p>}
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-bold tabular-nums text-[#111116]" aria-live="polite">
                      {formatMoney(computeLine(lineInput(line)).total, currency)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-5">
          <DocumentTotals totals={totals} currency={currency} />
        </div>
      </section>

      <section className="crm-form-section">
        <h3 className="crm-form-title">Datos de la factura</h3>
        <p className="crm-form-copy">El vencimiento por defecto procede de la configuración de ventas.</p>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="invoice-issueDate" className="crm-label crm-label-required">Fecha de emisión</label>
            <input id="invoice-issueDate" name="issueDate" type="date" required defaultValue={issueDate} disabled={pending} aria-invalid={errors.issueDate ? true : undefined} aria-describedby={errors.issueDate ? "invoice-issueDate-error" : undefined} className="crm-field" />
            {fieldError("issueDate")}
          </div>
          <div>
            <label htmlFor="invoice-dueDate" className="crm-label crm-label-required">Vencimiento</label>
            <input id="invoice-dueDate" name="dueDate" type="date" required defaultValue={dueDate} disabled={pending} aria-invalid={errors.dueDate ? true : undefined} aria-describedby={errors.dueDate ? "invoice-dueDate-error" : undefined} className="crm-field" />
            {fieldError("dueDate")}
          </div>
          <div className="md:col-span-2">
            <label htmlFor="invoice-notes" className="crm-label">Notas</label>
            <textarea id="invoice-notes" name="notes" rows={3} maxLength={3000} disabled={pending} className="crm-field" />
            {fieldError("notes")}
          </div>
        </div>
      </section>

      <div className="mt-7 flex flex-wrap justify-end gap-2 border-t border-[#E3E2EC] pt-5">
        <Link href={`/sales/orders/${orderId}`} className="inline-flex min-h-10 items-center rounded-[10px] border border-[#D2D1DD] bg-white px-4 text-xs font-bold text-[#55545F] hover:bg-[#F4F4F8]">Cancelar</Link>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending && <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />}
          {pending ? "Emitiendo…" : "Emitir factura"}
        </Button>
      </div>
    </form>
  );
}
