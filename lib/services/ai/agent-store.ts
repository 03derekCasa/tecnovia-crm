import "server-only";

import { AlreadyRunningError, type AgentStore } from "@/lib/ai/daily-sales-agent";
import type { Db } from "@/lib/supabase/server";

const AGENT = "daily_sales";
const ALREADY_RUNNING = "Ya se está generando un briefing";

export function createAgentStore(supabase: Db): AgentStore & { hasBriefingFor(date: string): Promise<boolean> } {
  return {
    async hasBriefingFor(date) {
      const { data, error } = await supabase
        .from("ai_daily_sales_briefings")
        .select("id")
        .eq("briefing_date", date)
        .is("user_id", null)
        .limit(1);
      if (error) throw new Error(error.message);
      return (data ?? []).length > 0;
    },
    async startRun() {
      const { data, error } = await supabase.rpc("start_ai_agent_run", { p_agent: AGENT });
      if (error) {
        if (error.code === "P0001" && error.message === ALREADY_RUNNING) throw new AlreadyRunningError(error.message);
        throw new Error(error.message);
      }
      return data as string;
    },
    async finishRun(runId, r) {
      const { error } = await supabase.rpc("finish_ai_agent_run", {
        p_run_id: runId,
        p_status: r.status,
        p_model: r.model,
        p_input_tokens: r.inputTokens,
        p_output_tokens: r.outputTokens,
        p_error: r.error,
        p_metadata: r.metadata,
      });
      if (error) throw new Error(error.message);
    },
    async saveBriefing(runId, p) {
      const { data, error } = await supabase.rpc("save_ai_daily_sales_briefing", { p_run_id: runId, p_briefing: p });
      if (error) throw new Error(error.message);
      return data as string;
    },
  };
}
