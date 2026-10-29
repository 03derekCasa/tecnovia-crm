import "server-only";

import type { BriefingContent, BriefingMetrics } from "@/lib/ai/schemas";
import { addDaysToDate, madridToday } from "@/lib/sales/status";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type StoredBriefing = BriefingContent & {
  id: string;
  briefing_date: string;
  metrics: BriefingMetrics;
  model: string | null;
  generated_at: string;
};

export type BriefingOverview = {
  latest: StoredBriefing | null;
  isToday: boolean;
  lastRun: { status: string; error: string | null; started_at: string } | null;
  unavailable: boolean;
};

export type BriefingSummary = { briefing_date: string; headline: string; generated_at: string };

const COLUMNS = "id, briefing_date, headline, summary, metrics, priorities, opportunities, wins, risks, changes, model, generated_at";
const AGENT = "daily_sales";

// Global briefing only (user_id is null). The older list columns are nullable jsonb, so they default to [];
// `changes` is `not null default '[]'` and is only guarded against a non-array value.
export function normalize(row: Record<string, unknown>): StoredBriefing {
  return {
    ...row,
    priorities: row.priorities ?? [],
    opportunities: row.opportunities ?? [],
    wins: row.wins ?? [],
    risks: row.risks ?? [],
    changes: Array.isArray(row.changes) ? row.changes : [],
  } as StoredBriefing;
}

export async function getBriefingOverview(): Promise<BriefingOverview> {
  try {
    const supabase = await createServerSupabaseClient();
    const [latest, run] = await Promise.all([
      supabase.from("ai_daily_sales_briefings").select(COLUMNS).is("user_id", null).order("briefing_date", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("ai_agent_runs").select("status, error, started_at").eq("agent_name", AGENT).order("started_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (latest.error) throw latest.error;
    if (run.error) throw run.error;
    const stored = latest.data ? normalize(latest.data) : null;
    return { latest: stored, isToday: stored?.briefing_date === madridToday(), lastRun: run.data, unavailable: false };
  } catch (error) {
    console.error("Daily sales briefing overview failed", error);
    return { latest: null, isToday: false, lastRun: null, unavailable: true };
  }
}

export async function getBriefingByDate(date: string): Promise<StoredBriefing | null> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("ai_daily_sales_briefings")
      .select(COLUMNS)
      .is("user_id", null)
      .eq("briefing_date", date)
      .maybeSingle();
    if (error) throw error;
    return data ? normalize(data) : null;
  } catch (error) {
    console.error("Daily sales briefing read failed", error);
    return null;
  }
}

export async function listRecentBriefings(days = 7): Promise<BriefingSummary[]> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("ai_daily_sales_briefings")
      .select("briefing_date, headline, generated_at")
      .is("user_id", null)
      .gte("briefing_date", addDaysToDate(madridToday(), -(days - 1)))
      .order("briefing_date", { ascending: false });
    if (error) throw error;
    return data ?? [];
  } catch (error) {
    console.error("Daily sales briefing history failed", error);
    return [];
  }
}
