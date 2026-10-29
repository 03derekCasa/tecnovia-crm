import "server-only";

import { AlreadyRunningError, type AgentStore } from "@/lib/ai/daily-sales-agent";
import type { PreviousBriefing } from "@/lib/ai/memory";
import type { Db } from "@/lib/supabase/server";

const DAILY_SALES_AGENT = "daily_sales";
const ALREADY_RUNNING = "Ya se está generando un briefing";
const HISTORY_LIMIT = 7;

export function createAgentStore(supabase: Db, agent: string = DAILY_SALES_AGENT): AgentStore & {
  hasBriefingFor(date: string): Promise<boolean>;
  /** Global briefings dated before `before`, newest first. */
  loadHistory(before: string, limit?: number): Promise<PreviousBriefing[]>;
} {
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
    async loadHistory(before, limit = HISTORY_LIMIT) {
      const { data, error } = await supabase
        .from("ai_daily_sales_briefings")
        .select("briefing_date, headline, priorities, metrics, raw_context")
        .is("user_id", null)
        .lt("briefing_date", before)
        .order("briefing_date", { ascending: false })
        .limit(limit);
      if (error) throw new Error(error.message);
      return (data ?? []) as PreviousBriefing[];
    },
    async startRun() {
      const { data, error } = await supabase.rpc("start_ai_agent_run", { p_agent: agent });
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
