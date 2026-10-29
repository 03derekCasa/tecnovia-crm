import { NextResponse } from "next/server";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { readAiConfig } from "@/lib/ai/config";
import { statusFor } from "@/lib/ai/daily-sales-agent";
import { getSalesPermissions } from "@/lib/sales/permissions";
import { runDailySalesWith } from "@/lib/services/ai/run-daily-sales";
import { createServerSupabaseClient } from "@/lib/supabase/server";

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

  const result = await runDailySalesWith({
    supabase: await createServerSupabaseClient(),
    permissions: getSalesPermissions(profile),
    trigger: "manual",
    config: ai.config,
  });

  if (!result.ok) return NextResponse.json({ error: result.message }, { status: statusFor(result) });
  return NextResponse.json({ briefingDate: result.briefingDate, generatedAt: result.generatedAt });
}
