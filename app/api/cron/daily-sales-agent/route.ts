import { NextResponse } from "next/server";
import { readAiConfig } from "@/lib/ai/config";
import { isAuthorizedCron } from "@/lib/ai/cron-auth";
import { statusFor } from "@/lib/ai/daily-sales-agent";
import { SYSTEM_PERMISSIONS } from "@/lib/sales/permissions";
import { madridToday } from "@/lib/sales/status";
import { createAgentStore } from "@/lib/services/ai/agent-store";
import { runDailySalesWith } from "@/lib/services/ai/run-daily-sales";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function handle(request: Request) {
  const auth = isAuthorizedCron(request.headers.get("authorization"), process.env.CRON_SECRET);
  if (auth === "missing_secret") return NextResponse.json({ error: "CRON_SECRET no configurado" }, { status: 503 });
  if (auth === "unauthorized") return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const ai = readAiConfig();
  if (!ai.ok) return NextResponse.json({ error: ai.message }, { status: 503 });

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "Falta configurar SUPABASE_SERVICE_ROLE_KEY." }, { status: 503 });
  }

  const supabase = createAdminClient();
  const store = createAgentStore(supabase);
  const briefingDate = madridToday();
  try {
    if (await store.hasBriefingFor(briefingDate)) return NextResponse.json({ skipped: true, briefingDate });
  } catch (error) {
    console.error("[cron] daily sales briefing check failed", error);
    return NextResponse.json({ error: "No se pudo comprobar el briefing de hoy." }, { status: 500 });
  }

  const result = await runDailySalesWith({ supabase, permissions: SYSTEM_PERMISSIONS, trigger: "cron", config: ai.config, store });
  if (!result.ok) return NextResponse.json({ error: result.message }, { status: statusFor(result) });
  return NextResponse.json({ briefingDate: result.briefingDate, generatedAt: result.generatedAt });
}

export { handle as GET, handle as POST };
