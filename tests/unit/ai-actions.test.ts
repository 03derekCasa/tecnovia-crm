import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { runDailySalesAgent, type AgentDeps, type AgentStore } from "@/lib/ai/daily-sales-agent";
import { resolveActions, type ProposedAction, type RefTarget } from "@/lib/ai/schemas";

const refs = new Map<string, RefTarget>([
  ["invoice:i1", { entity_type: "invoice", entity_id: "i1", url: "/sales/invoices/i1" }],
  ["product:p1", { entity_type: "product", entity_id: "p1", url: "/sales/products/p1" }],
  ["customer:company:c1", { entity_type: "customer", entity_id: "c1", url: "/sales/customers/company/c1" }],
  ["opportunity:o1", { entity_type: "opportunity", entity_id: "o1", url: "/opportunities" }],
  ["opportunity-request:r1", { entity_type: "opportunity", entity_id: "r1", url: "/requests/r1" }],
]);

const base = { title: "Titulo", reason: "Motivo", due_in_days: 3 };
const make = (a: Partial<ProposedAction> & Pick<ProposedAction, "type" | "ref">): ProposedAction => ({ ...base, ...a });

describe("resolveActions", () => {
  it("resolves a follow-up task with its due_in_days and the target", () => {
    const out = resolveActions([make({ type: "FOLLOWUP_TASK", ref: "invoice:i1", due_in_days: 7 })], refs);
    expect(out).toEqual([
      {
        type: "FOLLOWUP_TASK",
        title: "Titulo",
        reason: "Motivo",
        payload: { due_in_days: 7 },
        entity_type: "invoice",
        entity_id: "i1",
        url: "/sales/invoices/i1",
      },
    ]);
  });

  it("drops an action whose ref is unknown", () => {
    expect(resolveActions([make({ type: "FOLLOWUP_TASK", ref: "invoice:nope" })], refs)).toEqual([]);
  });

  it("keeps a note on either opportunity ref and records the ref kind", () => {
    const out = resolveActions(
      [
        make({ type: "OPPORTUNITY_NOTE", ref: "opportunity:o1", note_text: "a" }),
        make({ type: "OPPORTUNITY_NOTE", ref: "opportunity-request:r1", note_text: "b" }),
      ],
      refs,
    );
    expect(out.map((a) => a.payload)).toEqual([
      { note_text: "a", ref_kind: "opportunity" },
      { note_text: "b", ref_kind: "opportunity-request" },
    ]);
  });

  it("a note needs an opportunity ref and a text", () => {
    const out = resolveActions(
      [
        make({ type: "OPPORTUNITY_NOTE", ref: "invoice:i1", note_text: "a" }),
        make({ type: "OPPORTUNITY_NOTE", ref: "opportunity:o1" }),
      ],
      refs,
    );
    expect(out).toEqual([]);
  });

  it("an email needs a document or customer ref and a goal", () => {
    const out = resolveActions(
      [
        make({ type: "CUSTOMER_EMAIL", ref: "invoice:i1", email_goal: "ok" }),
        make({ type: "CUSTOMER_EMAIL", ref: "customer:company:c1", email_goal: "ok" }),
        make({ type: "CUSTOMER_EMAIL", ref: "opportunity:o1", email_goal: "no" }),
        make({ type: "CUSTOMER_EMAIL", ref: "product:p1", email_goal: "no" }),
        make({ type: "CUSTOMER_EMAIL", ref: "invoice:i1" }),
      ],
      refs,
    );
    expect(out.map((a) => a.entity_id)).toEqual(["i1", "c1"]);
    expect(out[0]?.payload).toEqual({ email_goal: "ok" });
  });
});

describe("runDailySalesAgent proposed actions", () => {
  it("passes the resolved actions to the save call", async () => {
    const json = JSON.stringify({
      headline: "h",
      summary: "s",
      proposed_actions: [
        { type: "FOLLOWUP_TASK", title: "Llamar", reason: "Vencida", ref: "invoice:i1" },
        { type: "FOLLOWUP_TASK", title: "Inventada", reason: "x", ref: "invoice:nope" },
      ],
    });
    const store = {
      startRun: vi.fn<AgentStore["startRun"]>(async () => "run-1"),
      finishRun: vi.fn<AgentStore["finishRun"]>(async () => {}),
      saveBriefing: vi.fn<AgentStore["saveBriefing"]>(async () => "2026-10-29"),
    };
    const deps: AgentDeps = {
      config: { provider: "openrouter", apiKey: "k", model: "m", fallbackModel: null, timeoutMs: 1000 },
      store,
      loadContext: async () => ({ context: {} as never, refs, metrics: {} as never }),
      callModel: (async () => ({ text: json, model: "m", inputTokens: 1, outputTokens: 1 })) as unknown as AgentDeps["callModel"],
      systemPrompt: "SYSTEM",
      trigger: "manual",
    };
    await runDailySalesAgent(deps);
    const saved = store.saveBriefing.mock.calls[0]![1];
    expect(saved.proposed_actions).toEqual([
      expect.objectContaining({ type: "FOLLOWUP_TASK", payload: { due_in_days: 3 }, entity_id: "i1", url: "/sales/invoices/i1" }),
    ]);
  });
});
