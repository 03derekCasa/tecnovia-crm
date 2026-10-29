import "server-only";
import { dbErrorMessage } from "@/lib/sales/errors";
import type { InvoiceStatus } from "@/lib/sales/types";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/** Records linked to a sales document (salesperson, opportunity, invoices), shared by quotes and orders. */

export type LinkedOpportunity = { id: string; title: string; request_id: string | null; request_subject: string | null };

export type LinkedInvoice = { id: string; number: string; status: InvoiceStatus; due_date: string; total: number };

export type Person = { first_name: string | null; last_name: string | null; email?: string | null };

export const personName = (p: Person) => [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email || "";

export async function salespeopleNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  // Names come from the `salespeople` view; `profiles` is never read directly by sales code.
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("salespeople")
    .select("id, first_name, last_name, email")
    .in("id", unique);
  if (error) throw new Error(dbErrorMessage(error));
  return new Map((data ?? []).map((s: Person & { id: string }) => [s.id, personName(s)]));
}

// Many-to-one embeds arrive as a single object (or null).
export type OpportunityRow = {
  id: string;
  title: string;
  owner_id: string | null;
  request_id: string | null;
  contact: (Person & { id: string }) | null;
  company: { id: string; name: string } | null;
  request: { id: string; contact_id: string | null; subject: string; lead_first_name: string | null; lead_last_name: string | null; lead_email: string | null } | null;
};

/** Opportunity with its request, or null when it does not exist or RLS hides it (non-admins). */
export async function readOpportunity(id: string): Promise<OpportunityRow | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("opportunities")
    .select("id, title, owner_id, request_id, contact:contacts(id, first_name, last_name, email), company:companies(id, name), request:requests(id, contact_id, subject, lead_first_name, lead_last_name, lead_email)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return data as OpportunityRow | null;
}

export function toLinkedOpportunity(row: OpportunityRow): LinkedOpportunity {
  return { id: row.id, title: row.title, request_id: row.request_id, request_subject: row.request?.subject ?? null };
}

/**
 * Invoices of an order. Only invoice managers can read invoices: null means "not available",
 * [] means "none yet" (also when there is no order).
 */
export async function orderInvoices(orderId: string | null, canManageInvoices: boolean): Promise<LinkedInvoice[] | null> {
  if (!canManageInvoices) return null;
  if (!orderId) return [];
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("invoices")
    .select("id, number, status, due_date, total")
    .eq("order_id", orderId)
    .order("created_at");
  if (error) throw new Error(dbErrorMessage(error));
  return data ?? [];
}
