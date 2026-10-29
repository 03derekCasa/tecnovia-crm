"use client";

import { useState } from "react";
import Decimal from "decimal.js";
import { toast } from "sonner";
import { LoaderCircle } from "lucide-react";
import { registerPaymentAction } from "@/app/(crm)/sales/invoices/actions";
import { MoneyInput } from "@/components/sales/money-input";
import { useSalesMutation } from "@/components/sales/use-sales-mutation";
import { Button } from "@/components/ui/button";
import { formatMoney, parseDecimal } from "@/lib/sales/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/sales/status";
import type { PaymentMethod } from "@/lib/sales/types";

type Props = {
  invoiceId: string;
  /** Pending amount, preloaded as the payment amount. Remount the form (key) when it changes. */
  amountDue: number;
  currency: string;
  today: string;
};

const METHODS = Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[];

export function PaymentForm({ invoiceId, amountDue, currency, today }: Props) {
  // One idempotency key per mounted form: a double submit or retry returns the same payment.
  const [requestId] = useState(() => crypto.randomUUID());
  const { pending, run } = useSalesMutation();
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");

    // The pending amount is known here, so an overpayment is flagged on the field (same text as SQL, which checks again).
    const amount = parseDecimal(text("amount"));
    if (amount !== null && new Decimal(amount).gt(amountDue)) {
      setErrors({ amount: `El pago supera el importe pendiente (${formatMoney(amountDue, currency)})` });
      toast.error("Revisa los campos marcados.");
      return;
    }

    setErrors({});
    // On success the record remounts this form (new key, so a new requestId) for the next payment, or hides it once paid.
    await run(
      () =>
        registerPaymentAction({
          invoiceId,
          requestId,
          amount: text("amount"),
          paymentDate: text("paymentDate"),
          method: text("method") as PaymentMethod,
          reference: text("reference"),
          notes: text("notes"),
        }),
      { onFieldErrors: setErrors },
    );
  }

  const describedBy = (name: string) => (errors[name] ? `payment-${name}-error` : undefined);
  const fieldError = (name: string) =>
    errors[name] && <p id={`payment-${name}-error`} className="crm-error">{errors[name]}</p>;

  return (
    <form onSubmit={onSubmit} className="crm-card rounded-2xl p-5 sm:p-7">
      <h3 className="crm-form-title">Registrar pago</h3>
      <p className="crm-form-copy">El importe se precarga con lo pendiente. El estado de la factura se actualiza al guardar.</p>
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
        <MoneyInput name="amount" label="Importe" required defaultValue={amountDue} error={errors.amount} disabled={pending} />
        <div>
          <label htmlFor="payment-paymentDate" className="crm-label crm-label-required">Fecha</label>
          <input id="payment-paymentDate" name="paymentDate" type="date" required defaultValue={today} disabled={pending} aria-invalid={errors.paymentDate ? true : undefined} aria-describedby={describedBy("paymentDate")} className="crm-field" />
          {fieldError("paymentDate")}
        </div>
        <div>
          <label htmlFor="payment-method" className="crm-label crm-label-required">Método</label>
          <select id="payment-method" name="method" required defaultValue="TRANSFER" disabled={pending} aria-invalid={errors.method ? true : undefined} aria-describedby={describedBy("method")} className="crm-field">
            {METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
          </select>
          {fieldError("method")}
        </div>
        <div>
          <label htmlFor="payment-reference" className="crm-label">Referencia</label>
          <input id="payment-reference" name="reference" maxLength={200} disabled={pending} aria-invalid={errors.reference ? true : undefined} aria-describedby={describedBy("reference")} className="crm-field" />
          {fieldError("reference")}
        </div>
        <div className="md:col-span-2">
          <label htmlFor="payment-notes" className="crm-label">Notas</label>
          <textarea id="payment-notes" name="notes" rows={2} maxLength={1000} disabled={pending} aria-invalid={errors.notes ? true : undefined} aria-describedby={describedBy("notes")} className="crm-field" />
          {fieldError("notes")}
        </div>
      </div>
      <div className="mt-5 flex justify-end">
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending && <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />}
          {pending ? "Registrando…" : "Registrar pago"}
        </Button>
      </div>
    </form>
  );
}
