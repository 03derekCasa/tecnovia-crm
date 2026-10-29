import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createAgentStore } from "@/lib/services/ai/agent-store";

function clientReturning(result: { data: unknown[] | null; error: { message: string } | null }) {
  const calls: [string, ...unknown[]][] = [];
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is"]) builder[m] = (...a: unknown[]) => (calls.push([m, ...a]), builder);
  builder.limit = async () => result;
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
