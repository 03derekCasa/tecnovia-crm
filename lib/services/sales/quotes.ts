import "server-only";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import { isUuid } from "@/lib/sales/params";
import { madridToday, openQuotesFilter } from "@/lib/sales/status";
import { requestToLink } from "@/lib/sales/request-link";
import { linkRequestToContact } from "@/lib/services/contacts";
import { orIlike } from "@/lib/services/sales/search";
import {
  orderInvoices,
  personName,
  readOpportunity,
  salespeopleNames,
  toLinkedOpportunity,
  type LinkedInvoice,
  type LinkedOpportunity,
  type Person,
} from "@/lib/services/sales/related";
import type { Quote, QuoteLine, QuoteStatus, SalesOrderStatus } from "@/lib/sales/types";
import type { QuoteInput } from "@/lib/validations/sales";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type QuoteListFilters = { q?: string; status?: QuoteStatus | "OPEN"; salespersonId?: string };

export type QuoteListRow = Pick<
  Quote,
  "id" | "number" | "status" | "customer_name" | "quote_date" | "valid_until" | "total" | "currency" | "salesperson_id"
> & { salesperson_name: string | null };

export type QuoteDetail = Quote & {
  lines: (QuoteLine & { product_name: string | null })[];
  contact: { id: string; name: string; email: string | null } | null;
  company: { id: string; name: string } | null;
  salesperson: { id: string; name: string } | null;
  /** Only present when the user can read the opportunity (opportunities are admin-only). */
  opportunity: LinkedOpportunity | null;
  order: { id: string; number: string; status: SalesOrderStatus } | null;
  /** Invoices of the order; null when the user cannot manage invoices. */
  invoices: LinkedInvoice[] | null;
};

/** Defaults for a new quote created from an opportunity. */
export type OpportunityQuoteDefaults = {
  opportunity: LinkedOpportunity;
  contact: { id: string; name: string; email: string | null } | null;
  company: { id: string; name: string } | null;
  salesperson: { id: string; name: string } | null;
  /** Sender of the originating request, used when the opportunity has no linked contact. */
  lead: { name: string; email: string } | null;
};

export async function listQuotes({ q, status, salespersonId }: QuoteListFilters = {}): Promise<QuoteListRow[]> {
  await requireSalesPermission();
  const today = madridToday();
  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("sales_quotes")
    .select("id, number, status, customer_name, quote_date, valid_until, total, currency, salesperson_id")
    .order("quote_date", { ascending: false })
    .order("number", { ascending: false });
  const term = q?.trim();
  if (term) query = query.or(orIlike(["number", "customer_name"], term));
  if (isUuid(salespersonId)) query = query.eq("salesperson_id", salespersonId);
  // EXPIRED is derived (SENT past its validity), so SENT/EXPIRED/OPEN filter on the date too.
  if (status === "OPEN") query = query.or(openQuotesFilter(today));
  else if (status === "SENT") query = query.eq("status", "SENT").gte("valid_until", today);
  else if (status === "EXPIRED") query = query.eq("status", "SENT").lt("valid_until", today);
  else if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw new Error(dbErrorMessage(error));
  const rows = (data ?? []) as Omit<QuoteListRow, "salesperson_name">[];
  const names = await salespeopleNames(rows.flatMap((r) => (r.salesperson_id ? [r.salesperson_id] : [])));
  return rows.map((r) => ({ ...r, salesperson_name: r.salesperson_id ? names.get(r.salesperson_id) ?? null : null }));
}

export async function getQuote(id: string): Promise<QuoteDetail | null> {
  const { permissions } = await requireSalesPermission();
  if (!isUuid(id)) return null;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("sales_quotes")
    .select("*, sales_quote_lines(*), contact:contacts(id, first_name, last_name, email), company:companies(id, name)")
    .eq("id", id)
    .order("position", { referencedTable: "sales_quote_lines" })
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (!data) return null;
  const { sales_quote_lines: rawLines, contact, company, ...quote } = data as Quote & {
    sales_quote_lines: QuoteLine[];
    contact: (Person & { id: string }) | null;
    company: { id: string; name: string } | null;
  };

  const productIds = [...new Set(rawLines.flatMap((l) => (l.product_id ? [l.product_id] : [])))];
  const [names, opportunity, order, products] = await Promise.all([
    salespeopleNames(quote.salesperson_id ? [quote.salesperson_id] : []),
    quote.opportunity_id ? readOpportunity(quote.opportunity_id) : null,
    supabase.from("sales_orders").select("id, number, status").eq("quote_id", quote.id).maybeSingle(),
    productIds.length
      ? supabase.from("products_catalog").select("id, name").in("id", productIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[], error: null }),
  ]);
  if (order.error) throw new Error(dbErrorMessage(order.error));
  if (products.error) throw new Error(dbErrorMessage(products.error));
  const productNames = new Map((products.data ?? []).map((p: { id: string; name: string }) => [p.id, p.name]));

  const invoices = await orderInvoices(order.data?.id ?? null, permissions.canManageInvoices);

  return {
    ...quote,
    lines: rawLines.map((l) => ({ ...l, product_name: l.product_id ? productNames.get(l.product_id) ?? null : null })),
    contact: contact ? { id: contact.id, name: personName(contact), email: contact.email ?? null } : null,
    company,
    salesperson: quote.salesperson_id ? { id: quote.salesperson_id, name: names.get(quote.salesperson_id) ?? "—" } : null,
    opportunity: opportunity ? toLinkedOpportunity(opportunity) : null,
    order: order.data ?? null,
    invoices,
  };
}

/** Preload for /sales/quotes/new?opportunityId=…; null when the opportunity is missing or unreadable. */
export async function getOpportunityQuoteDefaults(opportunityId: string): Promise<OpportunityQuoteDefaults | null> {
  await requireSalesPermission();
  if (!isUuid(opportunityId)) return null;
  const opportunity = await readOpportunity(opportunityId);
  if (!opportunity) return null;
  const names = await salespeopleNames(opportunity.owner_id ? [opportunity.owner_id] : []);
  const owner = opportunity.owner_id ? names.get(opportunity.owner_id) : undefined;
  const { contact, request } = opportunity;
  const lead = request && { name: personName({ first_name: request.lead_first_name, last_name: request.lead_last_name }), email: request.lead_email ?? "" };
  return {
    opportunity: toLinkedOpportunity(opportunity),
    contact: contact ? { id: contact.id, name: personName(contact), email: contact.email ?? null } : null,
    company: opportunity.company ?? null,
    // Owners who can no longer sell are not in the view; the form then falls back to the current user.
    salesperson: opportunity.owner_id && owner ? { id: opportunity.owner_id, name: owner } : null,
    lead: !contact && lead && (lead.name || lead.email) ? lead : null,
  };
}

export async function listQuotesForOpportunity(
  opportunityId: string,
): Promise<{ id: string; number: string; status: QuoteStatus; valid_until: string; total: number }[]> {
  await requireSalesPermission();
  if (!isUuid(opportunityId)) return [];
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("sales_quotes")
    .select("id, number, status, valid_until, total")
    .eq("opportunity_id", opportunityId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(dbErrorMessage(error));
  return data ?? [];
}

export async function saveQuote(input: QuoteInput): Promise<{ id: string; number: string }> {
  await requireSalesPermission();
  const supabase = await createServerSupabaseClient();
  const { data: id, error } = await supabase.rpc("save_quote", {
    p_quote: {
      id: input.id || undefined,
      request_id: input.id ? undefined : input.requestId,
      contact_id: input.contactId,
      company_id: input.companyId,
      opportunity_id: input.opportunityId,
      salesperson_id: input.salespersonId,
      quote_date: input.quoteDate,
      valid_until: input.validUntil,
      notes: input.notes || null,
      terms: input.terms || null,
      customer_name: input.customerName,
    },
    p_lines: input.lines.map((l) => ({
      product_id: l.productId,
      description: l.description,
      quantity: l.quantity,
      unit_price: l.unitPrice,
      discount_percent: l.discountPercent,
      tax_rate: l.taxRate,
    })),
  });
  if (error) throw new Error(dbErrorMessage(error));
  const { data, error: readError } = await supabase.from("sales_quotes").select("id, number").eq("id", id).single();
  if (readError) throw new Error(dbErrorMessage(readError));
  return data;
}

/**
 * Links the opportunity's request to the quote's contact customer so the customer record can navigate
 * back to the opportunity. Admin-only; a request that already has a contact is left alone.
 */
export async function linkQuoteCustomerToRequest(opportunityId: string, contactId: string): Promise<void> {
  const { permissions } = await requireSalesPermission();
  if (!permissions.isAdmin || !isUuid(opportunityId)) return;
  const opportunity = await readOpportunity(opportunityId);
  const request = opportunity?.request && opportunity.request_id ? { id: opportunity.request_id, contactId: opportunity.request.contact_id } : null;
  const requestId = requestToLink({ isAdmin: permissions.isAdmin, contactId, request });
  if (requestId) await linkRequestToContact(requestId, contactId);
}

export async function setQuoteStatus(id: string, status: QuoteStatus, reason?: string): Promise<void> {
  await requireSalesPermission();
  if (!isUuid(id)) throw new Error("Presupuesto no encontrado.");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("set_quote_status", {
    p_quote_id: id,
    p_status: status,
    p_reason: reason?.trim() || null,
  });
  if (error) throw new Error(dbErrorMessage(error));
}

export async function confirmQuote(id: string): Promise<{ orderId: string; orderNumber: string }> {
  await requireSalesPermission();
  if (!isUuid(id)) throw new Error("Presupuesto no encontrado.");
  const supabase = await createServerSupabaseClient();
  const { data: orderId, error } = await supabase.rpc("confirm_quote", { p_quote_id: id });
  if (error) throw new Error(dbErrorMessage(error));
  const { data, error: readError } = await supabase.from("sales_orders").select("number").eq("id", orderId).single();
  if (readError) throw new Error(dbErrorMessage(readError));
  return { orderId, orderNumber: data.number };
}
