import "server-only";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import { isUuid, singleParam } from "@/lib/sales/params";
import { computeCustomerStats, type CustomerStats } from "@/lib/sales/customer-stats";
import { madridToday } from "@/lib/sales/status";
import { orIlike } from "@/lib/services/sales/search";
import type { Invoice, Payment, Quote, SalesOrder } from "@/lib/sales/types";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type CustomerKind = "contact" | "company";

export type CustomerListRow = { kind: CustomerKind; id: string; name: string; meta: string; totalSold: string; pending: string };

export type CustomerQuote = Pick<Quote, "id" | "number" | "status" | "quote_date" | "valid_until" | "total" | "currency">;
export type CustomerOrder = Pick<SalesOrder, "id" | "number" | "status" | "order_date" | "total" | "currency">;
export type CustomerInvoice = Pick<Invoice, "id" | "number" | "status" | "issue_date" | "due_date" | "total" | "amount_due" | "currency">;
export type CustomerPayment = Pick<Payment, "id" | "amount" | "payment_date" | "payment_method" | "voided_at"> & {
  invoice: { id: string; number: string; currency: string };
};
export type CustomerOpportunity = {
  id: string;
  title: string;
  stage: string;
  value: number;
  currency: string;
  expected_close_date: string | null;
  notes: string | null;
};

export type CustomerSales = {
  customer: {
    kind: CustomerKind;
    id: string;
    name: string;
    subtitle: string | null;
    email: string | null;
    phone: string | null;
    taxId: string | null;
    /** Contact: its company. */
    company: { id: string; name: string } | null;
    /** Company: number of contacts whose documents are included. */
    contactCount: number;
  };
  stats: CustomerStats;
  /** Admin only (opportunities are admin-only); empty for everyone else. */
  opportunities: CustomerOpportunity[];
  quotes: CustomerQuote[];
  orders: CustomerOrder[];
  /** Empty without invoice access. */
  invoices: CustomerInvoice[];
  payments: CustomerPayment[];
  /** Contact/company notes first, then the notes of its opportunities. */
  notes: { source: string; text: string; href?: string }[];
};

const PAGE = 1000;
const IN_CHUNK = 100;
const MAX_LIST = 50;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** PostgREST caps responses at 1000 rows: reads every page so sums are never silently truncated. */
async function fetchAll<T>(page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(dbErrorMessage(error));
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += IN_CHUNK) out.push(items.slice(i, i + IN_CHUNK));
  return out;
}

const fullName = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ");

type Owners = { contact_id: string | null; company_id: string | null };
type ListQuote = Owners & Pick<Quote, "status" | "valid_until">;
type ListOrder = Owners & Pick<SalesOrder, "status" | "total" | "order_date">;
type ListInvoice = Owners & Pick<Invoice, "status" | "total" | "amount_due" | "issue_date">;

/**
 * Customers (contacts and companies) matching `q`: those with at least one sales document first, then the rest, up to 50.
 * A company's documents include those of its contacts; a document matching both counts once.
 */
export async function listCustomers(q?: string | string[]): Promise<CustomerListRow[]> {
  const { permissions } = await requireSalesPermission();
  const term = singleParam(q)?.trim();
  const supabase = createServerSupabaseClient();
  const today = madridToday();

  const [quotes, orders, invoices] = await Promise.all([
    fetchAll<ListQuote>((from, to) =>
      supabase.from("sales_quotes").select("contact_id, company_id, status, valid_until").order("id").range(from, to),
    ),
    fetchAll<ListOrder>((from, to) =>
      supabase.from("sales_orders").select("contact_id, company_id, status, total, order_date").order("id").range(from, to),
    ),
    permissions.canManageInvoices
      ? fetchAll<ListInvoice>((from, to) =>
          supabase.from("invoices").select("contact_id, company_id, status, total, amount_due, issue_date").order("id").range(from, to),
        )
      : Promise.resolve(null),
  ]);

  // Company of every contact that has documents, to attribute their documents to the company too.
  const documentContactIds = [
    ...new Set([...quotes, ...orders, ...(invoices ?? [])].map((d) => d.contact_id).filter((id): id is string => !!id)),
  ];
  const contactCompany = new Map<string, string>();
  for (const ids of chunks(documentContactIds)) {
    const { data, error } = await supabase.from("contacts").select("id, company_id").in("id", ids);
    if (error) throw new Error(dbErrorMessage(error));
    for (const c of data ?? []) if (c.company_id) contactCompany.set(c.id, c.company_id);
  }

  type Bucket = { quotes: ListQuote[]; orders: ListOrder[]; invoices: ListInvoice[] | null };
  const buckets = new Map<string, Bucket>();
  const bucket = (key: string): Bucket => {
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { quotes: [], orders: [], invoices: invoices ? [] : null }));
    return b;
  };
  const add = <K extends keyof Bucket>(kind: K, doc: Owners & Record<string, unknown>) => {
    const keys = new Set<string>();
    if (doc.contact_id) keys.add(`contact:${doc.contact_id}`);
    if (doc.company_id) keys.add(`company:${doc.company_id}`);
    const viaContact = doc.contact_id ? contactCompany.get(doc.contact_id as string) : undefined;
    if (viaContact) keys.add(`company:${viaContact}`);
    for (const key of keys) (bucket(key)[kind] as unknown[] | null)?.push(doc);
  };
  quotes.forEach((d) => add("quotes", d));
  orders.forEach((d) => add("orders", d));
  invoices?.forEach((d) => add("invoices", d));

  const withDocs = (kind: CustomerKind) =>
    [...buckets.keys()].filter((k) => k.startsWith(`${kind}:`)).map((k) => k.slice(kind.length + 1));
  const contactFilter = term ? orIlike(["first_name", "last_name", "email"], term) : null;
  const companyFilter = term ? orIlike(["name", "tax_id"], term) : null;

  type ContactRow = { id: string; first_name: string; last_name: string | null; email: string | null; company: { name: string } | null };
  type CompanyRow = { id: string; name: string; tax_id: string | null };
  const contactSelect = "id, first_name, last_name, email, company:companies(name)";
  const companySelect = "id, name, tax_id";

  async function readContacts(ids: string[]): Promise<ContactRow[]> {
    const rows: ContactRow[] = [];
    for (const part of chunks(ids)) {
      let query = supabase.from("contacts").select(contactSelect).in("id", part);
      if (contactFilter) query = query.or(contactFilter);
      const { data, error } = await query;
      if (error) throw new Error(dbErrorMessage(error));
      rows.push(...((data ?? []) as unknown as ContactRow[]));
    }
    return rows;
  }
  async function readCompanies(ids: string[]): Promise<CompanyRow[]> {
    const rows: CompanyRow[] = [];
    for (const part of chunks(ids)) {
      let query = supabase.from("companies").select(companySelect).in("id", part);
      if (companyFilter) query = query.or(companyFilter);
      const { data, error } = await query;
      if (error) throw new Error(dbErrorMessage(error));
      rows.push(...(data ?? []));
    }
    return rows;
  }
  // Enough rows so that, after dropping those that already have documents, MAX_LIST remain.
  async function readOthers(kind: CustomerKind, skip: Set<string>): Promise<(ContactRow | CompanyRow)[]> {
    const limit = MAX_LIST + skip.size;
    if (kind === "contact") {
      let query = supabase.from("contacts").select(contactSelect).order("first_name").limit(limit);
      if (contactFilter) query = query.or(contactFilter);
      const { data, error } = await query;
      if (error) throw new Error(dbErrorMessage(error));
      return ((data ?? []) as unknown as ContactRow[]).filter((c) => !skip.has(c.id)).slice(0, MAX_LIST);
    }
    let query = supabase.from("companies").select(companySelect).order("name").limit(limit);
    if (companyFilter) query = query.or(companyFilter);
    const { data, error } = await query;
    if (error) throw new Error(dbErrorMessage(error));
    return (data ?? []).filter((c) => !skip.has(c.id)).slice(0, MAX_LIST);
  }

  const contactIdsWithDocs = withDocs("contact");
  const companyIdsWithDocs = withDocs("company");
  const [docContacts, docCompanies, otherContacts, otherCompanies] = await Promise.all([
    readContacts(contactIdsWithDocs),
    readCompanies(companyIdsWithDocs),
    readOthers("contact", new Set(contactIdsWithDocs)) as Promise<ContactRow[]>,
    readOthers("company", new Set(companyIdsWithDocs)) as Promise<CompanyRow[]>,
  ]);

  const toRow = (kind: CustomerKind, id: string, name: string, meta: string): CustomerListRow => {
    const b = buckets.get(`${kind}:${id}`);
    const stats = b ? computeCustomerStats(b, today) : null;
    return { kind, id, name, meta, totalSold: stats?.totalSold ?? "0.00", pending: stats?.pendingCollection ?? "0.00" };
  };
  const contactRow = (c: ContactRow) =>
    toRow("contact", c.id, fullName(c.first_name, c.last_name), [c.company?.name, c.email].filter(Boolean).join(" · "));
  const companyRow = (c: CompanyRow) => toRow("company", c.id, c.name, c.tax_id ?? "");

  const byName = (a: CustomerListRow, b: CustomerListRow) => a.name.localeCompare(b.name, "es");
  const documented = [...docContacts.map(contactRow), ...docCompanies.map(companyRow)].sort(
    (a, b) => Number(b.totalSold) - Number(a.totalSold) || byName(a, b),
  );
  const others = [...otherContacts.map(contactRow), ...otherCompanies.map(companyRow)].sort(byName);
  return [...documented, ...others].slice(0, MAX_LIST);
}

type ContactRecord = {
  id: string;
  first_name: string;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  notes: string | null;
  company: { id: string; name: string } | null;
};
type CompanyRecord = {
  id: string;
  name: string;
  trade_name: string | null;
  tax_id: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
};

/** Sales record of a contact or company, or null when it does not exist. Company documents include its contacts'. */
export async function getCustomerSales(kind: CustomerKind, id: string): Promise<CustomerSales | null> {
  const { permissions } = await requireSalesPermission();
  if (!isUuid(id)) return null;
  const supabase = createServerSupabaseClient();
  const today = madridToday();

  let customer: CustomerSales["customer"];
  let ownNotes: string | null;
  let owners: string; // PostgREST `or` filter selecting the customer's documents (each document matched once)
  if (kind === "contact") {
    const { data, error } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, email, phone, job_title, notes, company:companies(id, name)")
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(dbErrorMessage(error));
    const c = data as unknown as ContactRecord | null;
    if (!c) return null;
    customer = {
      kind,
      id,
      name: fullName(c.first_name, c.last_name),
      subtitle: [c.job_title, c.company?.name].filter(Boolean).join(" · ") || null,
      email: c.email,
      phone: c.phone,
      taxId: null,
      company: c.company,
      contactCount: 0,
    };
    ownNotes = c.notes;
    owners = `contact_id.eq.${id}`;
  } else {
    const [companyRes, contactsRes] = await Promise.all([
      supabase.from("companies").select("id, name, trade_name, tax_id, email, phone, notes").eq("id", id).maybeSingle(),
      supabase.from("contacts").select("id").eq("company_id", id),
    ]);
    if (companyRes.error) throw new Error(dbErrorMessage(companyRes.error));
    if (contactsRes.error) throw new Error(dbErrorMessage(contactsRes.error));
    const c = companyRes.data as CompanyRecord | null;
    if (!c) return null;
    const contactIds = (contactsRes.data ?? []).map((x) => x.id);
    customer = {
      kind,
      id,
      name: c.name,
      subtitle: c.trade_name,
      email: c.email,
      phone: c.phone,
      taxId: c.tax_id,
      company: null,
      contactCount: contactIds.length,
    };
    ownNotes = c.notes;
    // One filter with OR keeps a document that matches both the company and one of its contacts a single row.
    owners = contactIds.length ? `company_id.eq.${id},contact_id.in.(${contactIds.join(",")})` : `company_id.eq.${id}`;
  }

  const [quotes, orders, invoices, opportunities] = await Promise.all([
    supabase
      .from("sales_quotes")
      .select("id, number, status, quote_date, valid_until, total, currency")
      .or(owners)
      .order("quote_date", { ascending: false })
      .order("number", { ascending: false }),
    supabase
      .from("sales_orders")
      .select("id, number, status, order_date, total, currency")
      .or(owners)
      .order("order_date", { ascending: false })
      .order("number", { ascending: false }),
    permissions.canManageInvoices
      ? supabase
          .from("invoices")
          .select("id, number, status, issue_date, due_date, total, amount_due, currency")
          .or(owners)
          .order("issue_date", { ascending: false })
          .order("number", { ascending: false })
      : null,
    permissions.isAdmin
      ? supabase
          .from("opportunities")
          .select("id, title, stage, value, currency, expected_close_date, notes")
          .or(owners)
          .order("created_at", { ascending: false })
      : null,
  ]);
  for (const res of [quotes, orders, invoices, opportunities]) if (res?.error) throw new Error(dbErrorMessage(res.error));

  const quoteRows = (quotes.data ?? []) as CustomerQuote[];
  const orderRows = (orders.data ?? []) as CustomerOrder[];
  const invoiceRows = (invoices?.data ?? []) as CustomerInvoice[];
  const opportunityRows = (opportunities?.data ?? []) as CustomerOpportunity[];

  const payments: CustomerPayment[] = [];
  for (const ids of chunks(invoiceRows.map((i) => i.id))) {
    const { data, error } = await supabase
      .from("payments")
      .select("id, amount, payment_date, payment_method, voided_at, invoice:invoices(id, number, currency)")
      .in("invoice_id", ids);
    if (error) throw new Error(dbErrorMessage(error));
    // Many-to-one embed: a single object at runtime.
    payments.push(...((data ?? []) as unknown as CustomerPayment[]));
  }
  payments.sort((a, b) => b.payment_date.localeCompare(a.payment_date));

  return {
    customer,
    stats: computeCustomerStats(
      { quotes: quoteRows, orders: orderRows, invoices: permissions.canManageInvoices ? invoiceRows : null },
      today,
    ),
    opportunities: opportunityRows,
    quotes: quoteRows,
    orders: orderRows,
    invoices: invoiceRows,
    payments,
    notes: [
      ...(ownNotes?.trim() ? [{ source: kind === "contact" ? "Contacto" : "Empresa", text: ownNotes }] : []),
      ...opportunityRows
        .filter((o) => o.notes?.trim())
        .map((o) => ({ source: `Oportunidad: ${o.title}`, text: o.notes as string, href: "/opportunities" })),
    ],
  };
}
