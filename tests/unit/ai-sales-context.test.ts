import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { loadHistory } = vi.hoisted(() => ({ loadHistory: vi.fn() }));

vi.mock("@/lib/services/ai/agent-store", () => ({ createAgentStore: () => ({ loadHistory }) }));
vi.mock("@/lib/services/sales/reports", async (importActual) => {
  const { normalizeSalesReport } = await import("@/lib/sales/report");
  return {
    ...(await importActual<typeof import("@/lib/services/sales/reports")>()),
    fetchSalesReport: async () => normalizeSalesReport(null),
    fetchAttentionItems: async () => [],
  };
});

import { loadDailySalesContext } from "@/lib/ai/tools/sales-context";
import { SYSTEM_PERMISSIONS } from "@/lib/sales/permissions";
import { madridToday } from "@/lib/sales/status";

/** Every query resolves to an empty result, whatever the chain. */
const emptyClient = () => {
  const builder: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_, prop) =>
        prop === "then"
          ? (resolve: (v: unknown) => void) => resolve({ data: [], error: null, count: 0 })
          : () => builder,
    },
  );
  return { from: () => builder } as never;
};

afterEach(() => vi.restoreAllMocks());

describe("loadDailySalesContext", () => {
  it("passes the previous briefings to the memory", async () => {
    loadHistory.mockResolvedValueOnce([
      { briefing_date: "2026-10-28", headline: "Ayer", priorities: [], metrics: {}, raw_context: { attention: [] } },
    ]);
    const { context } = await loadDailySalesContext(emptyClient(), SYSTEM_PERMISSIONS);
    expect(loadHistory).toHaveBeenCalledWith(madridToday());
    expect(context.memory?.previous).toEqual({ date: "2026-10-28", headline: "Ayer", priority_titles: [] });
  });

  it("survives a history read error with an empty memory", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    loadHistory.mockRejectedValueOnce(new Error("boom"));
    const { context } = await loadDailySalesContext(emptyClient(), SYSTEM_PERMISSIONS);
    expect(context.memory).toBeNull();
    expect(log).toHaveBeenCalled();
  });
});
