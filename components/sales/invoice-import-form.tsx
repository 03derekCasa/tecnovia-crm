"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, LoaderCircle } from "lucide-react";
import { confirmInvoiceImportAction, discardInvoiceImportAction } from "@/app/(crm)/sales/invoices/import/actions";
import { RemoteSearchSelect } from "@/components/forms/remote-search-select";
import { toImportFormInput, type ImportFormValues } from "@/components/sales/invoice-import-form-input";
import { LineEditor } from "@/components/sales/line-editor";
import { lineInputOf } from "@/components/sales/line-editor-state";
import { useSalesMutation } from "@/components/sales/use-sales-mutation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { InvoiceExtraction } from "@/lib/ai/invoice-extraction";
import { totalsMismatch } from "@/lib/sales/invoice-import";
import { formatMoney } from "@/lib/sales/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/sales/status";
import type { PaymentMethod } from "@/lib/sales/types";
import type { CustomerMatches } from "@/lib/services/sales/invoice-imports";
import type { SearchResult } from "@/lib/services/sales/search";

type Props = {
  initial: ImportFormValues;
  isAdmin: boolean;
  /** The importing user: default salesperson for admins, read-only Vendedor for the rest. */
  salesperson: SearchResult;
  currency: string;
  defaultTaxRate: string;
  printedTotals: InvoiceExtraction["printedTotals"];
  customerMatches: CustomerMatches;
  /** Dates the PDF did not show, filled with defaults. */
  guessed: { issueDate: boolean; dueDate: boolean };
  /** A blocking issue (withholding, foreign currency) disables confirming. */
  blocked: boolean;
};

const FORM_ID = "invoice-import-form";
const METHODS = Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[];
const TOTAL_LABELS = { subtotal: "Base imponible", taxTotal: "IVA", total: "Total" } as const;
const UNREAD = "No se ha leído en el PDF.";

export function InvoiceImportForm({ initial, isAdmin, salesperson, currency, defaultTaxRate, printedTotals, customerMatches, guessed, blocked }: Props) {
  const router = useRouter();
  const { pending, run } = useSalesMutation();
  const [lines, setLines] = useState(initial.lines);
  const [customer, setCustomer] = useState(initial.customer);
  // Bumped to remount the uncontrolled search when a candidate is picked from outside it.
  const [customerKey, setCustomerKey] = useState(0);
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const mismatch = totalsMismatch(lines.map(lineInputOf), printedTotals);
  const candidates: SearchResult[] = [
    ...customerMatches.companies.map((c) => ({ value: `company:${c.id}`, label: c.name, meta: c.tax_id ?? undefined, kind: "company" as const })),
    ...customerMatches.contacts.map((c) => ({ value: `contact:${c.id}`, label: c.label, kind: "contact" as const })),
  ];

  function pickCustomer(result: SearchResult) {
    setCustomer(result);
    setCustomerKey((k) => k + 1);
  }

  // The import RPC is idempotent per import, so a retried confirm returns the same invoice without a request id.
  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || blocked) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    setErrors({});
    const values: ImportFormValues = {
      ...initial,
      number: text("number"),
      issueDate: text("issueDate"),
      dueDate: text("dueDate"),
      customer,
      salespersonId: isAdmin ? text("salespersonId") : initial.salespersonId,
      customerName: text("customerName"),
      customerTaxId: text("customerTaxId"),
      customerEmail: text("customerEmail"),
      customerPhone: text("customerPhone"),
      customerAddress: text("customerAddress"),
      notes: text("notes"),
      lines,
      alreadyPaid,
      paymentDate: alreadyPaid ? text("paymentDate") : initial.paymentDate,
      paymentMethod: alreadyPaid ? (text("paymentMethod") as PaymentMethod) : initial.paymentMethod,
    };
    await run(() => confirmInvoiceImportAction(toImportFormInput(values, isAdmin)), {
      onFieldErrors: setErrors,
      onSuccess: (result) => router.push(`/sales/invoices/${result.data!.id}`),
    });
  }

  const errorId = (name: string) => `import-${name}-error`;
  const describedBy = (name: string, help?: boolean) =>
    [errors[name] && errorId(name), help && `import-${name}-help`].filter(Boolean).join(" ") || undefined;
  const fieldError = (name: string) => errors[name] && <p id={errorId(name)} className="crm-error">{errors[name]}</p>;
  const textField = (name: keyof ImportFormValues & string, label: string, options: { required?: boolean; maxLength: number; type?: string; wide?: boolean }) => {
    const unread = options.required && initial[name] === "";
    return (
      <div className={options.wide ? "md:col-span-2" : undefined}>
        <label htmlFor={`import-${name}`} className={`crm-label${options.required ? " crm-label-required" : ""}`}>{label}</label>
        <input
          id={`import-${name}`}
          name={name}
          type={options.type ?? "text"}
          maxLength={options.maxLength}
          defaultValue={String(initial[name])}
          disabled={pending}
          aria-invalid={errors[name] ? true : undefined}
          aria-describedby={describedBy(name, unread)}
          className="crm-field"
        />
        {unread && <p id={`import-${name}-help`} className="crm-help">{UNREAD}</p>}
        {fieldError(name)}
      </div>
    );
  };
  const dateField = (name: "issueDate" | "dueDate", label: string, help: string | false) => (
    <div>
      <label htmlFor={`import-${name}`} className="crm-label crm-label-required">{label}</label>
      <input
        id={`import-${name}`}
        name={name}
        type="date"
        required
        defaultValue={initial[name]}
        disabled={pending}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describedBy(name, Boolean(help))}
        className="crm-field"
      />
      {help && <p id={`import-${name}-help`} className="crm-help">{help}</p>}
      {fieldError(name)}
    </div>
  );

  return (
    <div className="crm-card rounded-2xl p-5 sm:p-7">
      <form id={FORM_ID} onSubmit={onSubmit} noValidate>
        <section className="crm-form-section">
          <h3 className="crm-form-title">Factura</h3>
          <p className="crm-form-copy">Revisa lo leído del PDF. El número se conserva tal cual: no consume la numeración del CRM.</p>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {textField("number", "Número", { required: true, maxLength: 50 })}
            {isAdmin ? (
              <RemoteSearchSelect name="salespersonId" label="Vendedor" type="salesperson" defaultValue={salesperson} disabled={pending} error={errors.salespersonId} />
            ) : (
              <div>
                <p className="crm-label">Vendedor</p>
                <p className="crm-field bg-card text-secondary">{salesperson.label}</p>
                <p className="crm-help">Solo un administrador puede asignar otro comercial.</p>
              </div>
            )}
            {dateField("issueDate", "Fecha de emisión", guessed.issueDate && "No se ha leído en el PDF: se ha puesto la fecha de hoy.")}
            {dateField("dueDate", "Vencimiento", guessed.dueDate && "No se ha leído en el PDF: se ha calculado con el plazo de la configuración.")}
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Cliente</h3>
          <p className="crm-form-copy">Los datos del cliente se guardan como aparecen en el PDF. Vincúlalo a un cliente del CRM o déjalo solo con los datos del PDF; los campos vacíos se toman del cliente elegido.</p>
          <div className="mt-4 space-y-4">
            <RemoteSearchSelect
              key={`customer-${customerKey}`}
              name="customer"
              label="Cliente del CRM"
              type="customer"
              placeholder="Solo datos del PDF"
              defaultValue={customer}
              onSelect={setCustomer}
              disabled={pending}
              error={errors.contactId || errors.companyId}
            />
            {!customer && candidates.length > 0 && (
              <div>
                <p className="crm-label">Posibles coincidencias</p>
                <ul className="flex flex-wrap gap-2">
                  {candidates.map((c) => (
                    <li key={c.value}>
                      <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => pickCustomer(c)}>
                        {c.label}
                        {c.meta && <span className="text-muted">{c.meta}</span>}
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {textField("customerName", "Nombre", { required: !customer, maxLength: 200 })}
              {textField("customerTaxId", "NIF", { maxLength: 50 })}
              {textField("customerEmail", "Email", { maxLength: 200, type: "email" })}
              {textField("customerPhone", "Teléfono", { maxLength: 40 })}
              {textField("customerAddress", "Dirección", { maxLength: 300, wide: true })}
            </div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Líneas</h3>
          <p className="crm-form-copy">Las líneas con importes negativos (descuentos) no se pueden importar: conviértelas en un descuento de línea o elimínalas.</p>
          <div className="mt-4 space-y-4">
            <LineEditor
              lines={lines}
              onChange={setLines}
              currency={currency}
              defaultTaxRate={defaultTaxRate}
              errors={errors}
              disabled={pending}
              emptyText="No se han leído líneas del PDF. Añade al menos una."
            />
            {mismatch && (
              <div role="status" className="crm-status-amber ml-auto flex w-full max-w-sm items-start gap-2 rounded-xl px-3 py-2.5 text-xs">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-bold">Los totales calculados no coinciden con los del PDF</p>
                  <ul className="mt-1 space-y-0.5 tabular-nums">
                    {mismatch.map((m) => (
                      <li key={m.field}>
                        {TOTAL_LABELS[m.field]}: calculado {formatMoney(m.computed, currency)}, en el PDF {formatMoney(m.printed, currency)}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Cobro y notas</h3>
          <div className="mt-4 space-y-4">
            <label className="flex items-center gap-2 text-xs font-semibold text-ink">
              <input type="checkbox" checked={alreadyPaid} disabled={pending} onChange={(e) => setAlreadyPaid(e.target.checked)} className="h-4 w-4 rounded border-line-strong" />
              Ya cobrada
            </label>
            {alreadyPaid && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label htmlFor="import-paymentDate" className="crm-label crm-label-required">Fecha de cobro</label>
                  <input
                    id="import-paymentDate"
                    name="paymentDate"
                    type="date"
                    required
                    defaultValue={initial.paymentDate}
                    disabled={pending}
                    aria-invalid={errors.paymentDate ? true : undefined}
                    aria-describedby={describedBy("paymentDate", true)}
                    className="crm-field"
                  />
                  <p id="import-paymentDate-help" className="crm-help">Se registra un cobro por el total calculado.</p>
                  {fieldError("paymentDate")}
                </div>
                <div>
                  <label htmlFor="import-paymentMethod" className="crm-label crm-label-required">Método</label>
                  <select
                    id="import-paymentMethod"
                    name="paymentMethod"
                    required
                    defaultValue={initial.paymentMethod}
                    disabled={pending}
                    aria-invalid={errors.paymentMethod ? true : undefined}
                    aria-describedby={describedBy("paymentMethod")}
                    className="crm-field"
                  >
                    {METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
                  </select>
                  {fieldError("paymentMethod")}
                </div>
              </div>
            )}
            <div>
              <label htmlFor="import-notes" className="crm-label">Notas</label>
              <textarea id="import-notes" name="notes" rows={3} maxLength={3000} defaultValue={initial.notes} disabled={pending} aria-invalid={errors.notes ? true : undefined} aria-describedby={describedBy("notes")} className="crm-field" />
              {fieldError("notes")}
            </div>
          </div>
        </section>
      </form>

      {/* Outside the form: the dialog's buttons would otherwise submit it. */}
      <div className="mt-7 flex flex-wrap justify-end gap-2 border-t border-line-soft pt-5">
        <ConfirmDialog
          trigger={<Button type="button" variant="secondary" disabled={pending}>Descartar</Button>}
          title="Descartar la importación"
          description="Se borrará el PDF subido y no se creará ninguna factura."
          confirmLabel="Descartar"
          onConfirm={() => run(() => discardInvoiceImportAction(initial.importId), { onSuccess: () => router.push("/sales/invoices") })}
        />
        <Button type="submit" form={FORM_ID} disabled={pending || blocked} aria-busy={pending}>
          {pending && <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />}
          Confirmar e importar
        </Button>
      </div>
    </div>
  );
}
