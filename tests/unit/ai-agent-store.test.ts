import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createAgentStore } from "@/lib/services/ai/agent-store";

function clientReturning(result: { data: unknown[] | null; error: { message: string } | null }) {
  const calls: [string, ...unknown[]][] = [];
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "lt", "order"]) builder[m] = (...a: unknown[]) => (calls.push([m, ...a]), builder);
  builder.limit = async (...a: unknown[]) => (calls.push(["limit", ...a]), result);
  return { client: { from: () => builder } as never, calls };
}

describe("hasBriefingFor", () => {
  it("looks for the global briefing of the date", async () => {
    const { client, calls } = clientReturning({ data: [{ id: "b1" }], error: null });
    await expect(createAgentStore(client).hasBriefingFor("2026-10-29")).resolves.toBe(true);
    expect(calls).toContainEqual(["eq", "briefing_date", "2026-10-29"]);
    expect(calls).toContainEqual(["is", "user_id", null]);
  });

  it("is false when there is no row", async () => {
    const { client } = clientReturning({ data: [], error: null });
    await expect(createAgentStore(client).hasBriefingFor("2026-10-29")).resolves.toBe(false);
  });

  it("throws on a read error", async () => {
    const { client } = clientReturning({ data: null, error: { message: "boom" } });
    await expect(createAgentStore(client).hasBriefingFor("2026-10-29")).rejects.toThrow("boom");
  });
});

describe("loadHistory", () => {
  it("reads up to 7 global briefings before the date, newest first", async () => {
    const row = { briefing_date: "2026-10-28", headline: "h", priorities: [], metrics: {}, raw_context: {} };
    const { client, calls } = clientReturning({ data: [row], error: null });
    await expect(createAgentStore(client).loadHistory("2026-10-29")).resolves.toEqual([row]);
    expect(calls).toEqual([
      ["select", "briefing_date, headline, priorities, metrics, raw_context"],
      ["is", "user_id", null],
      ["lt", "briefing_date", "2026-10-29"],
      ["order", "briefing_date", { ascending: false }],
      ["limit", 7],
    ]);
  });

  it("honours the limit and throws on a read error", async () => {
    const { client, calls } = clientReturning({ data: null, error: { message: "boom" } });
    await expect(createAgentStore(client).loadHistory("2026-10-29", 3)).rejects.toThrow("boom");
    expect(calls).toContainEqual(["limit", 3]);
  });
});
