import { NextResponse } from "next/server";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { readAiConfig } from "@/lib/ai/config";
import { loadSystemPrompt, runDailySalesAgent, statusFor } from "@/lib/ai/daily-sales-agent";
import { callModel } from "@/lib/ai/services/openrouter";
import { loadDailySalesContext } from "@/lib/ai/tools/sales-context";
import { createAgentStore } from "@/lib/services/ai/agent-store";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (profile?.role !== "ADMIN") {
    return NextResponse.json({ error: "Solo un administrador puede generar el briefing" }, { status: 403 });
  }

  const ai = readAiConfig();
  if (!ai.ok) return NextResponse.json({ error: ai.message }, { status: 503 });

  const result = await runDailySalesAgent({
    config: ai.config,
    store: createAgentStore(),
    loadContext: loadDailySalesContext,
    callModel,
    systemPrompt: loadSystemPrompt(),
  });

  if (!result.ok) return NextResponse.json({ error: result.message }, { status: statusFor(result) });
  return NextResponse.json({ briefingDate: result.briefingDate, generatedAt: result.generatedAt });
}
