import "server-only";

import type { AiConfig } from "@/lib/ai/config";
import { loadSystemPrompt, runDailySalesAgent, type AgentResult } from "@/lib/ai/daily-sales-agent";
import { callModel } from "@/lib/ai/services/llm";
import { loadDailySalesContext } from "@/lib/ai/tools/sales-context";
import type { SalesPermissions } from "@/lib/sales/permissions";
import { createAgentStore } from "@/lib/services/ai/agent-store";
import type { Db } from "@/lib/supabase/server";

/** Runs the daily sales agent with the given client; shared by the manual route and the cron route. */
export function runDailySalesWith(input: {
  supabase: Db;
  permissions: SalesPermissions;
  trigger: "manual" | "cron";
  config: AiConfig;
  store?: ReturnType<typeof createAgentStore>;
}): Promise<AgentResult> {
  return runDailySalesAgent({
    config: input.config,
    store: input.store ?? createAgentStore(input.supabase),
    loadContext: () => loadDailySalesContext(input.supabase, input.permissions),
    callModel,
    systemPrompt: loadSystemPrompt(),
    trigger: input.trigger,
  });
}
