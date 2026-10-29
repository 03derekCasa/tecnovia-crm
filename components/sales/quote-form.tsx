"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, LoaderCircle } from "lucide-react";
import { quickCreateCustomerAction } from "@/app/(crm)/sales/customers/actions";
import { saveQuoteAction } from "@/app/(crm)/sales/quotes/actions";
import { RemoteSearchSelect } from "@/components/forms/remote-search-select";
import { LineEditor } from "@/components/sales/line-editor";
import type { EditorLine } from "@/components/sales/line-editor-state";
import { customerId, toQuoteFormInput } from "@/components/sales/quote-form-input";
import { Button } from "@/components/ui/button";
import type { SearchResult } from "@/lib/services/sales/search";
import type { LinkedOpportunity } from "@/lib/services/sales/related";

export type QuoteFormInitial = {
  customer: SearchResult | null;
  company: SearchResult | null;
  /** Request sender to offer as a new customer when the opportunity has none. */
  lead: { name: string; email: string } | null;
  /** Admins only: the salesperson preselected in the search. */
  salesperson: SearchResult | null;
  /** Raw link saved with the quote, kept even when the user cannot read the opportunity. */
  opportunityId: string;
  /** Readable opportunity, for display only. */
  opportunity: LinkedOpportunity | null;
  quoteDate: string;
  validUntil: string;
  notes: string;
  terms: string;
  lines: EditorLine[];
};

type Props = {
  quoteId?: string;
  initial: QuoteFormInitial;
  isAdmin: boolean;
  /** Read-only Vendedor shown to non-admin sellers. */
  salespersonName: string;
  currency: string;
  defaultTaxRate: string;
  cancelHref: string;
};

type QuickCreate = { kind: "contact" | "company"; name: string; email: string; taxId: string };

export function QuoteForm({ quoteId, initial, isAdmin, salespersonName, currency, defaultTaxRate, cancelHref }: Props) {
  const router = useRouter();
  // One idempotency key per mounted form: a double submit or retry returns the same quote.
  const [requestId] = useState(() => crypto.randomUUID());
  const [lines, setLines] = useState(initial.lines);
  const [customer, setCustomer] = useState(initial.customer);
  const [company, setCompany] = useState(initial.company);
  // Bumped to remount the uncontrolled searches when their value is set from outside (auto-fill, quick-create).
  const [customerKey, setCustomerKey] = useState(0);
  const [companyKey, setCompanyKey] = useState(0);
  const [quickCreate, setQuickCreate] = useState<QuickCreate | null>(null);
  const [quickErrors, setQuickErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const leadQuery = initial.lead ? initial.lead.name || initial.lead.email : "";

  function selectCustomer(result: SearchResult | null) {
    setCustomer(result);
    if (!result) return;
    // The company of the customer (or the customer itself when it is a company) fills Empresa.
    const companyOf: SearchResult | null =
      result.kind === "company"
        ? { value: customerId(result.value, "company"), label: result.label, meta: result.meta }
        : result.extra?.company_id
          ? { value: result.extra.company_id, label: result.extra.company_name ?? "" }
          : null;
    setCompany(companyOf);
    setCompanyKey((k) => k + 1);
  }

  async function createCustomer() {
    if (!quickCreate || creating) return;
    setCreating(true);
    setQuickErrors({});
    try {
      const result = await quickCreateCustomerAction(quickCreate);
      if (!result.ok) {
        setQuickErrors(result.fieldErrors ?? {});
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      selectCustomer(result.data!);
      setCustomerKey((k) => k + 1);
      setQuickCreate(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo crear el cliente.");
    } finally {
      setCreating(false);
    }
  }

  // The pending flag is managed by hand: on success it stays set until the navigation replaces this form.
  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    setPending(true);
    setErrors({});
    try {
      const result = await saveQuoteAction(
        toQuoteFormInput({
          quoteId,
          requestId,
          customer,
          company,
          opportunityId: initial.opportunityId,
          isAdmin,
          fields: {
            salespersonId: text("salespersonId"),
            quoteDate: text("quoteDate"),
            validUntil: text("validUntil"),
            notes: text("notes"),
            terms: text("terms"),
          },
          lines,
        }),
      );
      if (!result.ok) {
        setErrors(result.fieldErrors ?? {});
        toast.error(result.message);
        setPending(false);
        return;
      }
      toast.success(result.message);
      // Stays pending until the record replaces this form (the action already revalidated it).
      router.push(`/sales/quotes/${result.data!.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar el presupuesto.");
      setPending(false);
    }
  }

  const fieldError = (name: string) =>
    errors[name] && <p id={`quote-${name}-error`} className="crm-error">{errors[name]}</p>;

  return (
    <form onSubmit={onSubmit} className="crm-card rounded-2xl p-5 sm:p-7">
      <section className="crm-form-section">
        <h3 className="crm-form-title">Cliente</h3>
        <p className="crm-form-copy">Los datos fiscales se copian al presupuesto al guardarlo.</p>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <RemoteSearchSelect
              key={`customer-${customerKey}`}
              name="customer"
              label="Cliente"
              type="customer"
              required
              placeholder="Nombre, email o NIF"
              defaultValue={customer}
              defaultQuery={leadQuery}
              onSelect={selectCustomer}
              disabled={pending}
              createLabel="Crear cliente"
              onCreate={async (query) => {
                setQuickErrors({});
                setQuickCreate({ kind: "contact", name: query, email: initial.lead && query === leadQuery ? initial.lead.email : "", taxId: "" });
                return null;
              }}
              error={errors.contactId || errors.customerName}
            />
            {quickCreate && (
              <div
                className="mt-2 space-y-3 rounded-xl bg-[#F4F4F8] p-3"
                role="group"
                aria-label="Crear cliente"
                // The panel lives inside the quote <form>: Enter creates the customer instead of saving the quote.
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.target instanceof HTMLButtonElement) return;
                  e.preventDefault();
                  void createCustomer();
                }}
              >
                <fieldset className="flex flex-wrap gap-4 text-xs font-semibold text-[#111116]">
                  <legend className="sr-only">Tipo de cliente</legend>
                  {(["contact", "company"] as const).map((kind) => (
                    <label key={kind} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="quick-kind"
                        checked={quickCreate.kind === kind}
                        onChange={() => setQuickCreate({ ...quickCreate, kind })}
                      />
                      {kind === "contact" ? "Persona" : "Empresa"}
                    </label>
                  ))}
                </fieldset>
                <div>
                  <label htmlFor="quick-name" className="crm-label crm-label-required">Nombre</label>
                  <input id="quick-name" value={quickCreate.name} maxLength={200} onChange={(e) => setQuickCreate({ ...quickCreate, name: e.target.value })} aria-invalid={quickErrors.name ? true : undefined} className="crm-field" />
                  {quickErrors.name && <p className="crm-error">{quickErrors.name}</p>}
                </div>
                {quickCreate.kind === "contact" ? (
                  <div>
                    <label htmlFor="quick-email" className="crm-label crm-label-required">Email</label>
                    <input id="quick-email" type="email" value={quickCreate.email} maxLength={200} placeholder="cliente@ejemplo.es" onChange={(e) => setQuickCreate({ ...quickCreate, email: e.target.value })} aria-invalid={quickErrors.email ? true : undefined} className="crm-field" />
                    {quickErrors.email && <p className="crm-error">{quickErrors.email}</p>}
                  </div>
                ) : (
                  <div>
                    <label htmlFor="quick-tax" className="crm-label">NIF</label>
                    <input id="quick-tax" value={quickCreate.taxId} maxLength={50} placeholder="B12345678" onChange={(e) => setQuickCreate({ ...quickCreate, taxId: e.target.value })} aria-invalid={quickErrors.taxId ? true : undefined} className="crm-field" />
                    {quickErrors.taxId && <p className="crm-error">{quickErrors.taxId}</p>}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" disabled={creating} onClick={createCustomer}>{creating ? "Creando…" : "Crear cliente"}</Button>
                  <Button type="button" size="sm" variant="secondary" disabled={creating} onClick={() => setQuickCreate(null)}>Cancelar</Button>
                </div>
              </div>
            )}
          </div>
          <RemoteSearchSelect
            key={`company-${companyKey}`}
            name="companyId"
            label="Empresa"
            type="company"
            placeholder="Se rellena con la empresa del contacto"
            defaultValue={company}
            onSelect={setCompany}
            disabled={pending}
            error={errors.companyId}
          />
          {initial.opportunityId && (
            <div className="md:col-span-2">
              <p className="crm-label">Oportunidad</p>
              {initial.opportunity ? (
                <Link
                  href={initial.opportunity.request_id ? `/requests/${initial.opportunity.request_id}` : "/opportunities"}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111116] hover:underline"
                >
                  {initial.opportunity.title} <ExternalLink size={12} aria-hidden="true" />
                </Link>
              ) : (
                <p className="text-xs text-[#55545F]">Vinculada</p>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="crm-form-section">
        <h3 className="crm-form-title">Condiciones</h3>
        <p className="crm-form-copy">La validez por defecto procede de la configuración de ventas.</p>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="quote-quoteDate" className="crm-label crm-label-required">Fecha</label>
            <input
              id="quote-quoteDate"
              name="quoteDate"
              type="date"
              required
              disabled={pending}
              defaultValue={initial.quoteDate}
              aria-invalid={errors.quoteDate ? true : undefined}
              aria-describedby={errors.quoteDate ? "quote-quoteDate-error" : undefined}
              className="crm-field"
            />
            {fieldError("quoteDate")}
          </div>
          <div>
            <label htmlFor="quote-validUntil" className="crm-label crm-label-required">Válido hasta</label>
            <input
              id="quote-validUntil"
              name="validUntil"
              type="date"
              required
              disabled={pending}
              defaultValue={initial.validUntil}
              aria-invalid={errors.validUntil ? true : undefined}
              aria-describedby={errors.validUntil ? "quote-validUntil-error" : undefined}
              className="crm-field"
            />
            {fieldError("validUntil")}
          </div>
          {isAdmin ? (
            <RemoteSearchSelect
              name="salespersonId"
              label="Vendedor"
              type="salesperson"
              defaultValue={initial.salesperson}
              disabled={pending}
              error={errors.salespersonId}
            />
          ) : (
            <div>
              <p className="crm-label">Vendedor</p>
              <p className="crm-field bg-[#F4F4F8] text-[#55545F]">{salespersonName}</p>
              <p className="crm-help">Solo un administrador puede asignar otro comercial.</p>
            </div>
          )}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="quote-notes" className="crm-label">Notas</label>
            <textarea id="quote-notes" name="notes" rows={3} maxLength={3000} defaultValue={initial.notes} className="crm-field" />
            {fieldError("notes")}
          </div>
          <div>
            <label htmlFor="quote-terms" className="crm-label">Condiciones</label>
            <textarea id="quote-terms" name="terms" rows={3} maxLength={3000} defaultValue={initial.terms} placeholder="Forma de pago, plazos de entrega…" className="crm-field" />
            {fieldError("terms")}
          </div>
        </div>
      </section>

      <section className="crm-form-section">
        <h3 className="crm-form-title">Líneas</h3>
        <p className="crm-form-copy">Al elegir un producto se rellenan descripción, precio e IVA; puedes cambiarlos.</p>
        <div className="mt-4">
          <LineEditor lines={lines} onChange={setLines} currency={currency} defaultTaxRate={defaultTaxRate} errors={errors} disabled={pending} />
        </div>
      </section>

      <div className="mt-7 flex flex-wrap justify-end gap-2 border-t border-[#E3E2EC] pt-5">
        <Link href={cancelHref} className="inline-flex min-h-10 items-center rounded-[10px] border border-[#D2D1DD] bg-white px-4 text-xs font-bold text-[#55545F] hover:bg-[#F4F4F8]">Cancelar</Link>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {pending && <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />}
          {pending ? "Guardando…" : "Guardar presupuesto"}
        </Button>
      </div>
    </form>
  );
}
