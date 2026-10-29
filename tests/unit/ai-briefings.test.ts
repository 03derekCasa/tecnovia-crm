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
import { changesLabel, dayLabel, lastGeneratedLabel, PRIORITY_DISPLAY } from "@/lib/ai/briefing-view";
import { isInternalPath } from "@/lib/utils/paths";
import { getBriefingByDate, getBriefingOverview, listRecentBriefings, normalize } from "@/lib/services/ai/briefings";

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

describe("getBriefingByDate and listRecentBriefings", () => {
  it("return empty values on db error instead of throwing", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(getBriefingByDate("2026-10-29")).resolves.toBeNull();
    await expect(listRecentBriefings()).resolves.toEqual([]);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});

describe("isInternalPath", () => {
  it("accepts in-app paths only", () => {
    expect(isInternalPath("/sales/invoices/abc")).toBe(true);
    expect(isInternalPath("//evil.example")).toBe(false);
    expect(isInternalPath("/\\evil.example")).toBe(false);
    expect(isInternalPath("javascript:alert(1)")).toBe(false);
    expect(isInternalPath("https://evil.example")).toBe(false);
    expect(isInternalPath("")).toBe(false);
    expect(isInternalPath(null)).toBe(false);
  });
});

describe("normalize", () => {
  it("old briefing without changes renders", () => {
    expect(normalize({ id: "1" }).changes).toEqual([]);
    expect(normalize({ id: "1", changes: null }).changes).toEqual([]);
    expect(normalize({ id: "1", changes: "oops" }).changes).toEqual([]);
  });
  it("keeps stored changes", () => {
    const changes = [{ title: "t", description: "d", entity_type: null, entity_id: null, url: null }];
    expect(normalize({ id: "1", changes }).changes).toEqual(changes);
  });
});

describe("changesLabel", () => {
  it("uses singular and plural", () => {
    expect(changesLabel(1)).toBe("1 cambio desde el último briefing");
    expect(changesLabel(3)).toBe("3 cambios desde el último briefing");
  });
});
