import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  AlreadyRunningError,
  runDailySalesAgent,
  statusFor,
  type AgentDeps,
  type AgentResult,
  type AgentStore,
} from "@/lib/ai/daily-sales-agent";
import type { BriefingMetrics, RefTarget } from "@/lib/ai/schemas";
import { ModelError, type ModelResponse } from "@/lib/ai/services/llm";

const metrics: BriefingMetrics = {
  sales_today: "100.00",
  sales_today_count: 1,
  sales_month: "1000.00",
  pending_quotes: 2,
  pending_quotes_value: "500.00",
  pending_invoice_amount: "300.00",
  orders_to_invoice: 1,
  unpaid_amount: "200.00",
  overdue_amount: "50.00",
  overdue_count: 1,
  average_ticket: "100.00",
  conversion_rate: 40,
};

const refs = new Map<string, RefTarget>([
  ["invoice:abc", { entity_type: "invoice", entity_id: "abc", url: "/sales/invoices/abc" }],
]);

const validJson = JSON.stringify({
  headline: "Hoy hay una factura vencida",
  summary: "Resumen del día.",
  priorities: [
    {
      priority: "HIGH",
      type: "OVERDUE_INVOICE",
      title: "Factura vencida",
      description: "Pendiente de cobro.",
      suggested_action: "Llamar al cliente.",
      ref: "invoice:abc",
    },
  ],
  changes: [{ title: "Factura cobrada", description: "Ya no está pendiente.", ref: "invoice:abc" }],
  metrics: { sales_today: "999999.00" },
});

const ok = (text: string, model = "primary"): ModelResponse => ({ text, model, inputTokens: 10, outputTokens: 5 });

function setup(opts: {
  responses?: (ModelResponse | ModelError)[];
  fallbackModel?: string | null;
  store?: Partial<AgentStore>;
  loadContext?: AgentDeps["loadContext"];
  /** Fake clock: milliseconds each model call takes, in call order. */
  durations?: number[];
  /** Fake clock: milliseconds the context load takes. */
  loadMs?: number;
  timeoutMs?: number;
}) {
  const clock = { t: 0 };
  let callIndex = 0;
  const queue = [...(opts.responses ?? [ok(validJson)])];
  const callModel = vi.fn(async () => {
    clock.t += opts.durations?.[callIndex++] ?? 0;
    const next = queue.shift();
    if (!next) throw new Error("no more responses");
    if (next instanceof ModelError) throw next;
    return next;
  });
  const store = {
    startRun: vi.fn<AgentStore["startRun"]>(async () => "run-1"),
    finishRun: vi.fn<AgentStore["finishRun"]>(async () => {}),
    saveBriefing: vi.fn<AgentStore["saveBriefing"]>(async () => "2026-10-29"),
  };
  Object.assign(store, opts.store);
  const deps: AgentDeps = {
    config: { provider: "openrouter", apiKey: "k", model: "primary", fallbackModel: opts.fallbackModel ?? null, timeoutMs: opts.timeoutMs ?? 1000 },
    store,
    loadContext:
      opts.loadContext ??
      (async () => {
        clock.t += opts.loadMs ?? 0;
        return { context: { date: "2026-10-29", metrics } as never, refs, metrics };
      }),
    callModel: callModel as unknown as AgentDeps["callModel"],
    systemPrompt: "SYSTEM",
    trigger: "manual",
    now: () => clock.t,
  };
  return { deps, callModel, store };
}

const unavailable = () => new ModelError("UNAVAILABLE", "down");

describe("runDailySalesAgent", () => {
  it("happy path saves system metrics, not model metrics", async () => {
    const { deps, store, callModel } = setup({});
    const result = await runDailySalesAgent(deps);
    expect(result).toMatchObject({ ok: true, briefingDate: "2026-10-29" });
    expect(callModel).toHaveBeenCalledTimes(1);
    const saved = (store.saveBriefing.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(saved.metrics).toEqual(metrics);
    expect(saved.priorities).toEqual([
      expect.objectContaining({ entity_type: "invoice", entity_id: "abc", url: "/sales/invoices/abc" }),
    ]);
    expect(saved.changes).toEqual([
      { title: "Factura cobrada", description: "Ya no está pendiente.", entity_type: "invoice", entity_id: "abc", url: "/sales/invoices/abc" },
    ]);
    expect(saved).toMatchObject({ input_tokens: 10, output_tokens: 5, metadata: { attempts: 1, fallback_used: false, repaired: false } });
  });

  it("trigger is stored in run metadata", async () => {
    const { deps, store } = setup({});
    await runDailySalesAgent({ ...deps, trigger: "cron" });
    const saved = (store.saveBriefing.mock.calls[0] as unknown[])[1] as { metadata: Record<string, unknown> };
    expect(saved.metadata.trigger).toBe("cron");
  });

  it("repairs once then succeeds", async () => {
    const { deps, store, callModel } = setup({ responses: [ok("not json"), ok(validJson)] });
    const result = await runDailySalesAgent(deps);
    expect(result.ok).toBe(true);
    expect(callModel).toHaveBeenCalledTimes(2);
    const repairCall = callModel.mock.calls[1] as unknown as [{ messages: { role: string; content: string }[] }];
    const roles = repairCall[0].messages.map((m) => m.role);
    expect(roles).toEqual(["system", "user", "assistant", "user"]);
    expect(repairCall[0].messages[3]!.content).toContain("La respuesta no cumple el esquema.");
    const saved = (store.saveBriefing.mock.calls[0] as unknown[])[1] as { metadata: unknown; input_tokens: number };
    expect(saved.metadata).toEqual({ attempts: 2, fallback_used: false, repaired: true, trigger: "manual" });
    expect(saved.input_tokens).toBe(20);
  });

  it("fails after one repair", async () => {
    const { deps, store, callModel } = setup({ responses: [ok("bad"), ok("still bad")] });
    const result = await runDailySalesAgent(deps);
    expect(result).toMatchObject({ ok: false, code: "INVALID_JSON" });
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(store.saveBriefing).not.toHaveBeenCalled();
    expect(store.finishRun).toHaveBeenCalledWith("run-1", expect.objectContaining({ status: "FAILED", error: "INVALID_JSON" }));
  });

  it("falls back once on UNAVAILABLE", async () => {
    const { deps, callModel, store } = setup({ responses: [unavailable(), ok(validJson, "fallback")], fallbackModel: "fallback" });
    const result = await runDailySalesAgent(deps);
    expect(result.ok).toBe(true);
    expect(callModel).toHaveBeenCalledTimes(2);
    expect((callModel.mock.calls[1] as unknown as [{ model: string }])[0].model).toBe("fallback");
    const saved = (store.saveBriefing.mock.calls[0] as unknown[])[1] as { model: string; metadata: unknown };
    expect(saved.model).toBe("fallback");
    expect(saved.metadata).toEqual({ attempts: 2, fallback_used: true, repaired: false, trigger: "manual", primary_error: "UNAVAILABLE: down" });
  });

  it("no fallback on AUTH", async () => {
    const { deps, callModel, store } = setup({ responses: [new ModelError("AUTH", "bad key", 401)], fallbackModel: "fallback" });
    const result = await runDailySalesAgent(deps);
    expect(result).toEqual({ ok: false, code: "MODEL_FAILED", message: "La clave del proveedor de IA no es válida." });
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(store.finishRun).toHaveBeenCalledTimes(1);
  });

  it("no fallback on BAD_RESPONSE", async () => {
    const { deps, callModel } = setup({ responses: [new ModelError("BAD_RESPONSE", "empty")], fallbackModel: "fallback" });
    const result = await runDailySalesAgent(deps);
    expect(result).toMatchObject({ ok: false, code: "MODEL_FAILED" });
    expect(callModel).toHaveBeenCalledTimes(1);
  });

  it("no fallback configured gives MODEL_FAILED", async () => {
    const { deps, callModel, store } = setup({ responses: [unavailable()] });
    const result = await runDailySalesAgent(deps);
    expect(result).toEqual({
      ok: false,
      code: "MODEL_FAILED",
      message: "No se pudo contactar con el modelo de IA. Inténtalo más tarde.",
    });
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(store.finishRun).toHaveBeenCalledWith("run-1", expect.objectContaining({ status: "FAILED" }));
  });

  it("TIMEOUT uses fallback", async () => {
    const { deps, callModel } = setup({ responses: [new ModelError("TIMEOUT", "slow"), ok(validJson)], fallbackModel: "fallback" });
    expect((await runDailySalesAgent(deps)).ok).toBe(true);
    expect(callModel).toHaveBeenCalledTimes(2);
  });

  it("already running maps to ALREADY_RUNNING without calling the model", async () => {
    const { deps, callModel, store } = setup({
      store: {
        startRun: vi.fn(async () => {
          throw new AlreadyRunningError("Ya se está generando un briefing");
        }),
      },
    });
    const result = await runDailySalesAgent(deps);
    expect(result).toEqual({ ok: false, code: "ALREADY_RUNNING", message: "Ya se está generando un briefing" });
    expect(callModel).not.toHaveBeenCalled();
    expect(store.finishRun).not.toHaveBeenCalled();
  });

  it("context load failure marks the run FAILED", async () => {
    const { deps, callModel, store } = setup({
      loadContext: async () => {
        throw new Error("db down");
      },
    });
    const result = await runDailySalesAgent(deps);
    expect(result).toMatchObject({ ok: false, code: "DB_ERROR" });
    expect(callModel).not.toHaveBeenCalled();
    expect(store.finishRun).toHaveBeenCalledWith("run-1", expect.objectContaining({ status: "FAILED", error: "db down" }));
  });

  it("save failure gives DB_ERROR", async () => {
    const { deps, store } = setup({
      store: {
        saveBriefing: vi.fn(async () => {
          throw new Error("boom");
        }),
      },
    });
    const result = await runDailySalesAgent(deps);
    expect(result).toEqual({ ok: false, code: "DB_ERROR", message: "No se pudo guardar el briefing." });
    expect(store.finishRun).toHaveBeenCalledTimes(1);
  });

  it("a failing finishRun is logged, not rethrown", async () => {
    const { deps } = setup({
      responses: [new ModelError("AUTH", "bad key", 401)],
      store: {
        finishRun: vi.fn(async () => {
          throw new Error("finish failed");
        }),
      },
    });
    await expect(runDailySalesAgent(deps)).resolves.toMatchObject({ ok: false, code: "MODEL_FAILED" });
  });

  it("never more than 3 model calls", async () => {
    const { deps, callModel } = setup({ responses: [unavailable(), ok("bad", "fallback"), ok("worse", "fallback")], fallbackModel: "fallback" });
    const result = await runDailySalesAgent(deps);
    expect(result).toMatchObject({ ok: false, code: "INVALID_JSON" });
    expect(callModel).toHaveBeenCalledTimes(3);
    expect((callModel.mock.calls[2] as unknown as [{ model: string }])[0].model).toBe("fallback");
  });

  it("empty context still produces a briefing", async () => {
    const { deps, store } = setup({
      loadContext: async () => ({ context: { date: "2026-10-29", metrics } as never, refs: new Map(), metrics }),
      responses: [ok(JSON.stringify({ headline: "Sin novedades", summary: "No hay datos relevantes." }))],
    });
    const result = await runDailySalesAgent(deps);
    expect(result.ok).toBe(true);
    const saved = (store.saveBriefing.mock.calls[0] as unknown[])[1] as { priorities: unknown[]; wins: unknown[]; changes: unknown[] };
    expect(saved.priorities).toEqual([]);
    expect(saved.wins).toEqual([]);
    expect(saved.changes).toEqual([]);
  });
});

describe("run time budget", () => {
  const timeoutOf = (callModel: { mock: { calls: unknown[][] } }, i: number) =>
    (callModel.mock.calls[i] as [{ config: { timeoutMs: number } }])[0].config.timeoutMs;

  it("each call gets the remaining budget as timeout", async () => {
    const { deps, callModel } = setup({
      responses: [new ModelError("TIMEOUT", "slow"), ok(validJson, "fallback")],
      fallbackModel: "fallback",
      timeoutMs: 45000,
      durations: [30000, 0],
    });
    expect((await runDailySalesAgent(deps)).ok).toBe(true);
    expect(timeoutOf(callModel, 0)).toBe(45000);
    expect(timeoutOf(callModel, 1)).toBeLessThanOrEqual(20000);
  });

  it("counts the context load against the budget", async () => {
    const { deps, callModel } = setup({ loadMs: 20000, timeoutMs: 45000 });
    expect((await runDailySalesAgent(deps)).ok).toBe(true);
    expect(timeoutOf(callModel, 0)).toBe(30000);
  });

  it("fails without a model call when loading used the whole budget", async () => {
    const { deps, callModel } = setup({ loadMs: 48000 });
    expect(await runDailySalesAgent(deps)).toMatchObject({ ok: false, code: "MODEL_FAILED" });
    expect(callModel).not.toHaveBeenCalled();
  });

  it("skips the repair when the budget is exhausted", async () => {
    const { deps, callModel, store } = setup({ responses: [ok("bad")], durations: [47000] });
    const result = await runDailySalesAgent(deps);
    expect(result).toMatchObject({ ok: false, code: "INVALID_JSON" });
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(store.finishRun).toHaveBeenCalledWith("run-1", expect.objectContaining({ status: "FAILED", error: "INVALID_JSON" }));
  });

  it("skips the fallback when the budget is exhausted", async () => {
    const { deps, callModel, store } = setup({
      responses: [new ModelError("TIMEOUT", "slow")],
      fallbackModel: "fallback",
      durations: [46000],
    });
    const result = await runDailySalesAgent(deps);
    expect(result).toMatchObject({ ok: false, code: "MODEL_FAILED" });
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(store.finishRun).toHaveBeenCalledWith("run-1", expect.objectContaining({ status: "FAILED" }));
  });
});

describe("statusFor", () => {
  const fail = (code: Extract<AgentResult, { ok: false }>["code"]): AgentResult => ({ ok: false, code, message: "x" });

  it("ok maps to 200", () => {
    expect(statusFor({ ok: true, briefingDate: "2026-10-29", generatedAt: "now" })).toBe(200);
  });
  it("already running maps to 409", () => {
    expect(statusFor(fail("ALREADY_RUNNING"))).toBe(409);
  });
  it("model failures map to 502", () => {
    expect(statusFor(fail("MODEL_FAILED"))).toBe(502);
    expect(statusFor(fail("INVALID_JSON"))).toBe(502);
  });
  it("db error maps to 500", () => {
    expect(statusFor(fail("DB_ERROR"))).toBe(500);
  });
});
