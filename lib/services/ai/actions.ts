import "server-only";

import type { EmailDraft, EmailRecord } from "@/lib/ai/customer-email";
import type { Db } from "@/lib/supabase/server";

export type ActionProposal = {
  id: string;
  type: string;
  status: string;
  payload: { email_goal?: string } | null;
  entity_type: string | null;
  entity_id: string | null;
  url: string | null;
};

const DOCUMENT_COLUMNS = {
  invoice: { table: "invoices", columns: "number, total, amount_due, due_date, customer_name" },
  quote: { table: "sales_quotes", columns: "number, total, valid_until, customer_name" },
  order: { table: "sales_orders", columns: "number, total, customer_name" },
} as const;

const COMPANY_CUSTOMER_URL = "/sales/customers/company/";

export async function getProposal(supabase: Db, id: string): Promise<ActionProposal | null> {
  const { data, error } = await supabase
    .from("ai_action_proposals")
    .select("id, type, status, payload, entity_type, entity_id, url")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ActionProposal | null) ?? null;
}

async function loadCompanyName(supabase: Db): Promise<string | null> {
  const { data, error } = await supabase.from("company_settings").select("trade_name, legal_name").maybeSingle();
  if (error) throw new Error(error.message);
  return data?.trade_name || data?.legal_name || null;
}

async function loadCustomerName(supabase: Db, proposal: ActionProposal): Promise<string | null> {
  if (proposal.url?.startsWith(COMPANY_CUSTOMER_URL)) {
    const { data, error } = await supabase.from("companies").select("name").eq("id", proposal.entity_id).maybeSingle();
    if (error) throw new Error(error.message);
    return data?.name ?? null;
  }
  const { data, error } = await supabase.from("contacts").select("first_name, last_name").eq("id", proposal.entity_id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? [data.first_name, data.last_name].filter(Boolean).join(" ") || null : null;
}

/** The record behind a CUSTOMER_EMAIL proposal, or null when it no longer exists. Contact columns are never selected. */
export async function loadEmailRecord(supabase: Db, proposal: ActionProposal): Promise<EmailRecord | null> {
  const company_name = await loadCompanyName(supabase);
  const entityType = proposal.entity_type;

  if (entityType === "customer") {
    const customer_name = await loadCustomerName(supabase, proposal);
    return customer_name ? { kind: "customer", company_name, customer_name } : null;
  }
  if (entityType !== "invoice" && entityType !== "quote" && entityType !== "order") return null;

  const { table, columns } = DOCUMENT_COLUMNS[entityType];
  const { data, error } = await supabase.from(table).select(columns).eq("id", proposal.entity_id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? ({ kind: entityType, company_name, ...(data as object) } as EmailRecord) : null;
}

export async function saveEmailDraft(supabase: Db, proposalId: string, draft: EmailDraft): Promise<void> {
  const { error } = await supabase.rpc("save_ai_action_draft", { p_proposal_id: proposalId, p_draft: draft });
  if (error) throw new Error(error.message);
}
