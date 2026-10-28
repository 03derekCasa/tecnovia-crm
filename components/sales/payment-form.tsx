"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LoaderCircle } from "lucide-react";
import { registerPaymentAction } from "@/app/(crm)/sales/invoices/actions";
import { MoneyInput } from "@/components/sales/money-input";
import { Button } from "@/components/ui/button";
import { PAYMENT_METHOD_LABELS } from "@/lib/sales/status";
import type { PaymentMethod } from "@/lib/sales/types";

type Props = {
  invoiceId: string;
  /** Pending amount, preloaded as the payment amount. Remount the form (key) when it changes. */
  amountDue: number;
  today: string;
};

const METHODS = Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[];

export function PaymentForm({ invoiceId, amountDue, today }: Props) {
  const router = useRouter();
  // One idempotency key per mounted form: a double submit or retry returns the same payment.
  const [requestId] = useState(() => crypto.randomUUID());
  const [running, setRunning] = useState(false);
  // router.refresh() is a synchronous router update, so a transition does track it.
  const [refreshing, startRefresh] = useTransition();
  const pending = running || refreshing;
  const [errors, setErrors] = useState<Record<string, string>>({});

  // React 18.3 does not track async transitions, so the pending flag is managed by hand.
  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    setRunning(true);
    setErrors({});
    try {
      const result = await registerPaymentAction({
        invoiceId,
        requestId,
        amount: text("amount"),
        paymentDate: text("paymentDate"),
        method: text("method") as PaymentMethod,
        reference: text("reference"),
        notes: text("notes"),
      });
      if (!result.ok) {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.message);
        setRunning(false);
        return;
      }
      toast.success(`✓ ${result.message}`);
      // The record remounts this form (new key, so a new requestId) for the next payment, or hides it once paid.
      startRefresh(() => {
        setRunning(false);
        router.refresh();
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo registrar el pago.");
      setRunning(false);
    }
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
