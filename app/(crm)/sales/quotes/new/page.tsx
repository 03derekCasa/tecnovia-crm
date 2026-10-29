import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { QuoteForm, type QuoteFormInitial } from "@/components/sales/quote-form";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { isUuid, singleParam } from "@/lib/sales/params";
import { toInputDecimal } from "@/lib/sales/money";
import { addDaysToDate, madridToday } from "@/lib/sales/status";
import { getOpportunityQuoteDefaults } from "@/lib/services/sales/quotes";
import { getCompanySettings } from "@/lib/services/sales/settings";

export default async function NewQuotePage(props: { searchParams: Promise<{ opportunityId?: string | string[] }> }) {
  const searchParams = await props.searchParams;
  const { profile, permissions } = await requireSalesPermission();
  const opportunityId = singleParam(searchParams.opportunityId);
  const [settings, fromOpportunity] = await Promise.all([
    getCompanySettings(),
    // Unreadable (non-admin) or missing opportunities are ignored.
    isUuid(opportunityId) ? getOpportunityQuoteDefaults(opportunityId) : null,
  ]);
  const me = { value: profile.id, label: [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.email };
  const today = madridToday();
  const contact = fromOpportunity?.contact;
  const company = fromOpportunity?.company;
  const owner = fromOpportunity?.salesperson;

  const initial: QuoteFormInitial = {
    customer: contact
      ? { value: `contact:${contact.id}`, label: contact.name, meta: contact.email ?? undefined, kind: "contact" }
      : company
        ? { value: `company:${company.id}`, label: company.name, kind: "company" }
        : null,
    company: company ? { value: company.id, label: company.name } : null,
    lead: fromOpportunity?.lead ?? null,
    salesperson: owner ? { value: owner.id, label: owner.name } : me,
    opportunityId: fromOpportunity?.opportunity.id ?? "",
    opportunity: fromOpportunity?.opportunity ?? null,
    quoteDate: today,
    validUntil: addDaysToDate(today, settings.quote_validity_days),
    notes: fromOpportunity?.opportunity.title ?? "",
    terms: "",
    lines: [],
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Breadcrumbs items={[{ label: "Presupuestos", href: "/sales/quotes" }, { label: "Nuevo presupuesto" }]} />
      <header>
        <p className="crm-kicker">Ventas</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Nuevo presupuesto</h2>
        <p className="mt-1 text-xs text-[#55545F]">Se guarda como borrador; podrás editarlo hasta marcarlo como enviado.</p>
      </header>
      <QuoteForm
        initial={initial}
        isAdmin={permissions.isAdmin}
        salespersonName={me.label}
        currency={settings.currency}
        defaultTaxRate={toInputDecimal(settings.default_tax_rate)}
        cancelHref="/sales/quotes"
      />
    </div>
  );
}
