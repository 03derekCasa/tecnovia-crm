import "server-only";

import { ProposalUnavailableError, type EmailDraft, type EmailRecord } from "@/lib/ai/customer-email";
import type { ACTION_TYPES, EntityType } from "@/lib/ai/schemas";
import { dbErrorMessage } from "@/lib/sales/errors";
import { salespeopleNames } from "@/lib/services/sales/related";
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

/** A proposal as the briefing page shows it. */
export type ProposalView = {
  id: string;
  type: (typeof ACTION_TYPES)[number];
  title: string;
  reason: string;
  /** SUPERSEDED rows are not listed. */
  status: "PROPOSED" | "EXECUTED" | "DISMISSED";
  payload: { due_in_days?: number; note_text?: string; email_goal?: string; draft?: EmailDraft };
  entity_type: EntityType | null;
  url: string | null;
  decided_at: string | null;
  result: { reason?: string | null } | null;
  decided_by_name: string | null;
  /** Mailto recipient of a PROPOSED CUSTOMER_EMAIL; read for the page only, never sent to the model. */
  recipient: string | null;
};

type ProposalRow = Omit<ProposalView, "decided_by_name" | "recipient"> & { entity_id: string | null; decided_by: string | null };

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
  if (error) throw new Error(dbErrorMessage(error));
  return (data as ActionProposal | null) ?? null;
}

async function loadCompanyName(supabase: Db): Promise<string | null> {
  const { data, error } = await supabase.from("company_settings").select("trade_name, legal_name").maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return data?.trade_name || data?.legal_name || null;
}

async function emailOf(supabase: Db, table: "contacts" | "companies", id: string): Promise<string | null> {
  const { data, error } = await supabase.from(table).select("email").eq("id", id).maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return data?.email || null;
}

/** The customer's email: the contact's, else the company's; null when there is none. */
async function loadRecipient(supabase: Db, proposal: Pick<ProposalRow, "entity_type" | "entity_id" | "url">): Promise<string | null> {
  const { entity_type: entityType, entity_id: entityId } = proposal;
  if (!entityId) return null;
  if (entityType === "customer") {
    return emailOf(supabase, proposal.url?.startsWith(COMPANY_CUSTOMER_URL) ? "companies" : "contacts", entityId);
  }
  if (entityType !== "invoice" && entityType !== "quote" && entityType !== "order") return null;
  const { data, error } = await supabase.from(DOCUMENT_COLUMNS[entityType].table).select("contact_id, company_id").eq("id", entityId).maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (data?.contact_id) return emailOf(supabase, "contacts", data.contact_id);
  return data?.company_id ? emailOf(supabase, "companies", data.company_id) : null;
}

/**
 * The briefing's pending and decided proposals, oldest first, with who decided them and the mailto recipient of
 * pending emails. Superseded ones stay in the table for the audit trail but are not shown.
 */
export async function listBriefingProposals(supabase: Db, briefingId: string): Promise<ProposalView[]> {
  const { data, error } = await supabase
    .from("ai_action_proposals")
    .select("id, type, title, reason, status, payload, entity_type, entity_id, url, decided_by, decided_at, result")
    .eq("briefing_id", briefingId)
    .neq("status", "SUPERSEDED")
    .order("created_at")
    .order("id");
  if (error) throw new Error(dbErrorMessage(error));
  const rows = (data ?? []) as ProposalRow[];
  const names = await salespeopleNames(rows.flatMap((r) => (r.decided_by ? [r.decided_by] : [])));
  return Promise.all(
    rows.map(async ({ entity_id, decided_by, ...row }) => ({
      ...row,
      decided_by_name: decided_by ? (names.get(decided_by) ?? null) : null,
      recipient: row.type === "CUSTOMER_EMAIL" && row.status === "PROPOSED" ? await loadRecipient(supabase, { ...row, entity_id }) : null,
    })),
  );
}

/** PROPOSED actions of a briefing, for the dashboard card. */
export async function countProposedActions(supabase: Db, briefingId: string): Promise<number> {
  const { count, error } = await supabase
    .from("ai_action_proposals")
    .select("id", { count: "exact", head: true })
    .eq("briefing_id", briefingId)
    .eq("status", "PROPOSED");
  if (error) throw new Error(dbErrorMessage(error));
  return count ?? 0;
}

/** Runs a PROPOSED action with the admin's validated input; approve_ai_action checks it again for the stored type. */
export async function approveAction(supabase: Db, id: string, input: Record<string, string>): Promise<void> {
  const { error } = await supabase.rpc("approve_ai_action", { p_proposal_id: id, p_input: input });
  if (error) throw new Error(dbErrorMessage(error));
}

export async function dismissAction(supabase: Db, id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc("dismiss_ai_action", { p_proposal_id: id, p_reason: reason || null });
  if (error) throw new Error(dbErrorMessage(error));
}

async function loadCustomerName(supabase: Db, proposal: ActionProposal): Promise<string | null> {
  if (proposal.url?.startsWith(COMPANY_CUSTOMER_URL)) {
    const { data, error } = await supabase.from("companies").select("name").eq("id", proposal.entity_id).maybeSingle();
    if (error) throw new Error(dbErrorMessage(error));
    return data?.name ?? null;
  }
  const { data, error } = await supabase.from("contacts").select("first_name, last_name").eq("id", proposal.entity_id).maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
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
  if (error) throw new Error(dbErrorMessage(error));
  return data ? ({ kind: entityType, company_name, ...(data as object) } as EmailRecord) : null;
}

export async function saveEmailDraft(supabase: Db, proposalId: string, draft: EmailDraft): Promise<void> {
  const { error } = await supabase.rpc("save_ai_action_draft", { p_proposal_id: proposalId, p_draft: draft });
  if (!error) return;
  // The model call takes seconds: the proposal may have been decided or superseded in the meantime.
  const current = await getProposal(supabase, proposalId).catch(() => null);
  if (current && current.status !== "PROPOSED") throw new ProposalUnavailableError(dbErrorMessage(error));
  throw new Error(dbErrorMessage(error));
}
