import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { readAiConfig } from "@/lib/ai/config";
import { buildEmailFacts, draftCustomerEmail, loadEmailPrompt, PROPOSAL_UNAVAILABLE_MESSAGE } from "@/lib/ai/customer-email";
import { statusFor } from "@/lib/ai/daily-sales-agent";
import { callModel } from "@/lib/ai/services/llm";
import { getProposal, loadEmailRecord, saveEmailDraft } from "@/lib/services/ai/actions";
import { createAgentStore } from "@/lib/services/ai/agent-store";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const CUSTOMER_EMAIL_AGENT = "customer_email";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (profile?.role !== "ADMIN") {
    return NextResponse.json({ error: "Solo un administrador puede preparar borradores" }, { status: 403 });
  }

  const ai = readAiConfig();
  if (!ai.ok) return NextResponse.json({ error: ai.message }, { status: 503 });

  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "La acción no existe" }, { status: 404 });

  const supabase = await createServerSupabaseClient();
  let proposal;
  let record;
  try {
    proposal = await getProposal(supabase, id);
    if (!proposal) return NextResponse.json({ error: "La acción no existe" }, { status: 404 });
    if (proposal.type !== "CUSTOMER_EMAIL") return NextResponse.json({ error: "Solo los correos admiten borrador" }, { status: 409 });
    if (proposal.status !== "PROPOSED") return NextResponse.json({ error: PROPOSAL_UNAVAILABLE_MESSAGE }, { status: 409 });
    record = await loadEmailRecord(supabase, proposal);
  } catch (e) {
    console.error("AI customer email: could not load the proposal", e);
    return NextResponse.json({ error: "No se pudieron cargar los datos del CRM." }, { status: 500 });
  }
  if (!record) return NextResponse.json({ error: "El registro ya no existe" }, { status: 404 });

  const result = await draftCustomerEmail({
    config: ai.config,
    store: createAgentStore(supabase, CUSTOMER_EMAIL_AGENT),
    saveDraft: (draft) => saveEmailDraft(supabase, id, draft),
    callModel,
    systemPrompt: loadEmailPrompt(),
    facts: buildEmailFacts(record),
    goal: proposal.payload?.email_goal ?? "",
    proposalId: id,
  });

  if (!result.ok) return NextResponse.json({ error: result.message }, { status: statusFor(result) });
  return NextResponse.json(result.draft);
}
