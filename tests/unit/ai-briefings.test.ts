import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => {
  const failing = { data: null, error: { message: "boom" } };
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "order", "limit", "gte", "maybeSingle"]) chain[m] = () => chain;
  chain.then = (resolve: (v: unknown) => unknown) => resolve(failing);
  return { createServerSupabaseClient: () => ({ from: () => chain }) };
});

import { PRIORITY_LEVELS } from "@/lib/ai/schemas";
import { dayLabel, lastGeneratedLabel, PRIORITY_DISPLAY } from "@/lib/ai/briefing-view";
import { getBriefingOverview } from "@/lib/services/ai/briefings";

describe("lastGeneratedLabel", () => {
  it("says ayer with Madrid time", () => {
    // 22:30 UTC on 28 Oct is 23:30 in Madrid (CET, UTC+1)
    expect(lastGeneratedLabel("2026-10-28T22:30:00Z", "2026-10-29")).toBe("Último briefing generado ayer a las 23:30.");
  });
  it("uses the Madrid day near midnight", () => {
    // 23:30 UTC on 28 Oct is already 29 Oct (00:30) in Madrid
    expect(lastGeneratedLabel("2026-10-28T23:30:00Z", "2026-10-29")).toBe("Último briefing generado hoy a las 00:30.");
  });
  it("uses the date for older briefings", () => {
    expect(lastGeneratedLabel("2026-10-20T08:05:00Z", "2026-10-29")).toBe("Último briefing generado el 20/10/2026 a las 10:05.");
  });
});

describe("dayLabel", () => {
  it("handles today, yesterday and older dates", () => {
    expect(dayLabel("2026-10-29", "2026-10-29")).toBe("Hoy");
    expect(dayLabel("2026-10-28", "2026-10-29")).toBe("Ayer");
    expect(dayLabel("2026-10-25", "2026-10-29")).toBe("25/10/2026");
  });
});

describe("PRIORITY_DISPLAY", () => {
  it("has a label and tone for every level", () => {
    for (const level of PRIORITY_LEVELS) {
      expect(PRIORITY_DISPLAY[level].label).toBeTruthy();
      expect(["clay", "attention", "neutral"]).toContain(PRIORITY_DISPLAY[level].tone);
    }
  });
});

describe("getBriefingOverview", () => {
  it("returns empty state on db error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(getBriefingOverview()).resolves.toEqual({ latest: null, isToday: false, lastRun: null, unavailable: true });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
