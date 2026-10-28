import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { dbErrorMessage } from "@/lib/sales/errors";

export type SearchType = "customer" | "company" | "product" | "salesperson";

export type SearchResult = {
  value: string;
  label: string;
  meta?: string;
  kind?: "contact" | "company";
  extra?: Record<string, string | null>;
};

const MAX_RESULTS = 10;

export const SEARCH_TYPES: readonly SearchType[] = ["customer", "company", "product", "salesperson"];

/**
 * Builds a quoted PostgREST filter value for `ilike`. `%`, `_` and `\` are escaped for LIKE;
 * the surrounding double quotes make `,` and `()` literal inside `.or()`.
 */
export function ilikeValue(q: string): string {
  const like = q.replace(/[\\%_]/g, "\\$&");
  return `"%${like.replace(/[\\"]/g, "\\$&")}%"`;
}

/** Quoted PostgREST value for an exact `eq` comparison. */
function eqValue(q: string): string {
  return `"${q.replace(/[\\"]/g, "\\$&")}"`;
}

export const orIlike = (columns: string[], q: string) => columns.map((c) => `${c}.ilike.${ilikeValue(q)}`).join(",");
const fullName = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ");

export async function searchEntities(type: SearchType, rawQuery: string): Promise<SearchResult[]> {
  const q = rawQuery.trim();
  if (q.length < 1) return [];
  const supabase = createServerSupabaseClient();

  if (type === "customer" || type === "company") {
    const companies = supabase
      .from("companies")
      .select("id, name, tax_id")
      .or(orIlike(["name", "tax_id"], q))
      .order("name")
      .limit(MAX_RESULTS);
    const mapCompanies = (rows: { id: string; name: string; tax_id: string | null }[]): SearchResult[] =>
      rows.map((c) => ({
        value: type === "company" ? c.id : `company:${c.id}`,
        label: c.name,
        meta: c.tax_id ?? undefined,
        kind: "company",
      }));

    if (type === "company") {
      const { data, error } = await companies;
      if (error) throw new Error(dbErrorMessage(error));
      return mapCompanies(data ?? []);
    }

    const [contactsRes, companiesRes] = await Promise.all([
      supabase
        .from("contacts")
        .select("id, first_name, last_name, email, company_id, company:companies(name)")
        .or(orIlike(["first_name", "last_name", "email"], q))
        .order("first_name")
        .limit(MAX_RESULTS),
      companies,
    ]);
    if (contactsRes.error) throw new Error(dbErrorMessage(contactsRes.error));
    if (companiesRes.error) throw new Error(dbErrorMessage(companiesRes.error));
    const contacts: SearchResult[] = (contactsRes.data ?? []).map((c) => ({
      value: `contact:${c.id}`,
      label: fullName(c.first_name, c.last_name),
      meta: c.email,
      kind: "contact",
      // Lets document forms pre-fill the contact's company.
      // Many-to-one embed: a single object (or null) at runtime.
      extra: { company_id: c.company_id, company_name: (c.company as unknown as { name: string } | null)?.name ?? null },
    }));
    return [...contacts, ...mapCompanies(companiesRes.data ?? [])].slice(0, MAX_RESULTS);
  }

  if (type === "product") {
    const { data, error } = await supabase
      .from("products_catalog")
      .select("id, name, sku, description, sale_price, tax_rate")
      .eq("active", true)
      .or(`${orIlike(["name", "sku"], q)},barcode.eq.${eqValue(q)}`)
      .order("name")
      .limit(MAX_RESULTS);
    if (error) throw new Error(dbErrorMessage(error));
    return (data ?? []).map((p) => ({
      value: p.id,
      label: p.name,
      meta: p.sku ?? undefined,
      extra: {
        sale_price: String(p.sale_price),
        tax_rate: String(p.tax_rate),
        description: p.description,
        sku: p.sku,
      },
    }));
  }

  const { data, error } = await supabase
    .from("salespeople")
    .select("id, first_name, last_name, email")
    .or(orIlike(["first_name", "last_name", "email"], q))
    .order("first_name")
    .limit(MAX_RESULTS);
  if (error) throw new Error(dbErrorMessage(error));
  return (data ?? []).map((s) => ({
    value: s.id,
    label: fullName(s.first_name, s.last_name) || s.email,
    meta: s.email,
  }));
}
