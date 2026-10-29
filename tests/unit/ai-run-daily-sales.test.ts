import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { runDailySalesAgent, createAgentStore, loadDailySalesContext } = vi.hoisted(() => ({
  runDailySalesAgent: vi.fn(),
  createAgentStore: vi.fn(),
  loadDailySalesContext: vi.fn(),
}));

vi.mock("@/lib/ai/daily-sales-agent", () => ({ runDailySalesAgent, loadSystemPrompt: () => "PROMPT" }));
vi.mock("@/lib/services/ai/agent-store", () => ({ createAgentStore }));
vi.mock("@/lib/ai/tools/sales-context", () => ({ loadDailySalesContext }));
vi.mock("@/lib/ai/services/llm", () => ({ callModel: vi.fn() }));
vi.mock("@/lib/auth", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { runDailySalesWith } from "@/lib/services/ai/run-daily-sales";
import { SYSTEM_PERMISSIONS } from "@/lib/sales/permissions";

const config = { provider: "openrouter", apiKey: "k", model: "m", fallbackModel: null, timeoutMs: 1000 } as const;

describe("runDailySalesWith", () => {
  beforeEach(() => vi.clearAllMocks());

  it("runner passes the given client to the store and the context loader", async () => {
    const supabase = { tag: "client" } as never;
    const store = { tag: "store" };
    createAgentStore.mockReturnValue(store);
    loadDailySalesContext.mockResolvedValue("ctx");
    runDailySalesAgent.mockResolvedValue({ ok: true, briefingDate: "2026-10-29", generatedAt: "t" });

    const result = await runDailySalesWith({ supabase, permissions: SYSTEM_PERMISSIONS, trigger: "cron", config });

    expect(result).toMatchObject({ ok: true });
    expect(createAgentStore).toHaveBeenCalledWith(supabase);
    const deps = runDailySalesAgent.mock.calls[0]![0];
    expect(deps).toMatchObject({ config, store, trigger: "cron", systemPrompt: "PROMPT" });
    await expect(deps.loadContext()).resolves.toBe("ctx");
    expect(loadDailySalesContext).toHaveBeenCalledWith(supabase, SYSTEM_PERMISSIONS);
  });

  it("uses the given store instead of creating one", async () => {
    const store = { tag: "store" } as never;
    runDailySalesAgent.mockResolvedValue({ ok: true });
    await runDailySalesWith({ supabase: {} as never, permissions: SYSTEM_PERMISSIONS, trigger: "manual", config, store });
    expect(createAgentStore).not.toHaveBeenCalled();
    expect(runDailySalesAgent.mock.calls[0]![0].store).toBe(store);
  });
});
