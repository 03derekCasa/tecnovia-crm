import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { getCurrentUserAndProfile, readAiConfig, getProposal, loadEmailRecord, saveEmailDraft, createAgentStore, callModel } = vi.hoisted(() => ({
  getCurrentUserAndProfile: vi.fn(),
  readAiConfig: vi.fn(),
  getProposal: vi.fn(),
  loadEmailRecord: vi.fn(),
  saveEmailDraft: vi.fn(),
  createAgentStore: vi.fn(),
  callModel: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUserAndProfile }));
vi.mock("@/lib/ai/config", () => ({ readAiConfig }));
vi.mock("@/lib/services/ai/actions", () => ({ getProposal, loadEmailRecord, saveEmailDraft }));
vi.mock("@/lib/services/ai/agent-store", () => ({ createAgentStore }));
vi.mock("@/lib/ai/services/llm", async (importOriginal) => ({ ...(await importOriginal<object>()), callModel }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({}) }));

import { POST } from "@/app/api/ai/actions/[id]/email-draft/route";
import { buildEmailFacts, draftCustomerEmail, ProposalUnavailableError, type EmailDraftDeps, type EmailRecord } from "@/lib/ai/customer-email";
import { AlreadyRunningError } from "@/lib/ai/daily-sales-agent";
import { ModelError, type ModelResponse } from "@/lib/ai/services/llm";

const validDraft = JSON.stringify({ subject: "Recordatorio de la factura INV-1", body: "Estimado cliente, ..." });
const ok = (text: string): ModelResponse => ({ text, model: "m", inputTokens: 10, outputTokens: 5 });

function setup(responses: (ModelResponse | ModelError)[], store: Partial<EmailDraftDeps["store"]> = {}) {
  const queue = [...responses];
  const model = vi.fn(async () => {
    const next = queue.shift();
    if (!next) throw new Error("no more responses");
    if (next instanceof ModelError) throw next;
    return next;
  });
  const deps = {
    config: { provider: "openrouter", apiKey: "k", model: "m", fallbackModel: null, timeoutMs: 1000 },
    store: {
      startRun: vi.fn(async () => "run-1"),
      finishRun: vi.fn(async () => {}),
      ...store,
    },
    saveDraft: vi.fn(async () => {}),
    callModel: model as unknown as EmailDraftDeps["callModel"],
    systemPrompt: "SYSTEM",
    facts: { company: "Tecnovia", customer: "Ana Pérez" },
    goal: "Recordar el pago",
    proposalId: "p1",
  } satisfies EmailDraftDeps;
  return { deps, model };
}

describe("buildEmailFacts", () => {
  it("fact sheet has no contact data and preformats amounts and dates", () => {
    const record = {
      kind: "invoice",
      company_name: "Tecnovia",
      number: "INV-1",
      total: 1210,
      amount_due: "605.5",
      due_date: "2026-11-01",
      customer_name: "Ana Pérez",
      email: "ana@example.com",
      phone: "600123123",
      address: "Calle Mayor 1",
    } as unknown as EmailRecord;
    const facts = buildEmailFacts(record);
    expect(facts).toEqual({
      company: "Tecnovia",
      customer: "Ana Pérez",
      document: { type: "factura", number: "INV-1", total: "1210,00 €", amount_due: "605,50 €", due_date: "01/11/2026" },
    });
    const json = JSON.stringify(facts);
    for (const leaked of ["ana@example.com", "600123123", "Calle Mayor"]) expect(json).not.toContain(leaked);
  });

  it("covers quotes, orders and customers", () => {
    expect(buildEmailFacts({ kind: "quote", company_name: null, number: "Q-1", total: "10", valid_until: "2026-12-01", customer_name: null }).document).toEqual({
      type: "presupuesto",
      number: "Q-1",
      total: "10,00 €",
      valid_until: "01/12/2026",
    });
    expect(buildEmailFacts({ kind: "order", company_name: null, number: "SO-1", total: 5, customer_name: "X" }).document).toEqual({
      type: "pedido",
      number: "SO-1",
      total: "5,00 €",
    });
    expect(buildEmailFacts({ kind: "customer", company_name: "T", customer_name: "X" })).toEqual({ company: "T", customer: "X" });
  });
});

describe("draftCustomerEmail", () => {
  it("returns the draft, saves it and closes the run", async () => {
    const { deps, model } = setup([ok(validDraft)]);
    const result = await draftCustomerEmail(deps);
    expect(result).toEqual({ ok: true, draft: { subject: "Recordatorio de la factura INV-1", body: "Estimado cliente, ..." } });
    expect(model).toHaveBeenCalledTimes(1);
    expect(deps.saveDraft).toHaveBeenCalledWith({ subject: "Recordatorio de la factura INV-1", body: "Estimado cliente, ..." });
    expect(deps.store.finishRun).toHaveBeenCalledWith(
      "run-1",
      expect.objectContaining({ status: "SUCCEEDED", error: null, inputTokens: 10, outputTokens: 5, metadata: { attempts: 1, repaired: false, proposal_id: "p1" } }),
    );
  });

  it("sends the goal and facts, never contact data", async () => {
    const { deps, model } = setup([ok(validDraft)]);
    await draftCustomerEmail(deps);
    const { messages } = (model.mock.calls[0] as unknown as [{ messages: { content: string }[] }])[0];
    expect(JSON.parse(messages[1]!.content)).toEqual({ goal: "Recordar el pago", facts: deps.facts });
  });

  it("repairs once then succeeds", async () => {
    const { deps, model } = setup([ok("not json"), ok(validDraft)]);
    const result = await draftCustomerEmail(deps);
    expect(result.ok).toBe(true);
    expect(model).toHaveBeenCalledTimes(2);
    const repair = (model.mock.calls[1] as unknown as [{ messages: { role: string; content: string }[] }])[0].messages;
    expect(repair.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(repair[3]!.content).toContain("La respuesta no cumple el esquema.");
  });

  it("fails after one repair and does not save", async () => {
    const { deps, model } = setup([ok("bad"), ok(JSON.stringify({ subject: "", body: "x" }))]);
    const result = await draftCustomerEmail(deps);
    expect(result).toMatchObject({ ok: false, code: "INVALID_JSON" });
    expect(model).toHaveBeenCalledTimes(2);
    expect(deps.saveDraft).not.toHaveBeenCalled();
    expect(deps.store.finishRun).toHaveBeenCalledWith("run-1", expect.objectContaining({ status: "FAILED", error: "INVALID_JSON" }));
  });

  it("auth error message", async () => {
    const { deps } = setup([new ModelError("AUTH", "401")]);
    const result = await draftCustomerEmail(deps);
    expect(result).toEqual({ ok: false, code: "MODEL_FAILED", message: "La clave del proveedor de IA no es válida." });
    expect(deps.saveDraft).not.toHaveBeenCalled();
  });

  it("maps an unavailable model to MODEL_FAILED", async () => {
    const { deps } = setup([new ModelError("UNAVAILABLE", "down")]);
    expect(await draftCustomerEmail(deps)).toMatchObject({ ok: false, code: "MODEL_FAILED" });
  });

  it("a save error closes the run as failed", async () => {
    const { deps } = setup([ok(validDraft)]);
    deps.saveDraft.mockRejectedValueOnce(new Error("rpc failed"));
    expect(await draftCustomerEmail(deps)).toMatchObject({ ok: false, code: "DB_ERROR" });
    expect(deps.store.finishRun).toHaveBeenCalledWith("run-1", expect.objectContaining({ status: "FAILED", error: "rpc failed" }));
  });

  it("tells the admin to reload when the proposal was decided or superseded meanwhile", async () => {
    const { deps } = setup([ok(validDraft)]);
    deps.saveDraft.mockRejectedValueOnce(new ProposalUnavailableError("superseded"));
    expect(await draftCustomerEmail(deps)).toEqual({
      ok: false,
      code: "DB_ERROR",
      message: "Esta acción ya no está disponible; vuelve a cargar la página.",
    });
  });

  it("reports a run already in progress", async () => {
    const { deps, model } = setup([], { startRun: vi.fn(async () => Promise.reject(new AlreadyRunningError("x"))) });
    expect(await draftCustomerEmail(deps)).toMatchObject({ ok: false, code: "ALREADY_RUNNING" });
    expect(model).not.toHaveBeenCalled();
  });

  it("does not start a call without time budget", async () => {
    const clock = { t: 0 };
    const { deps, model } = setup([ok("bad"), ok(validDraft)]);
    model.mockImplementationOnce(async () => {
      clock.t += 48_000;
      return ok("bad");
    });
    const result = await draftCustomerEmail({ ...deps, now: () => clock.t });
    expect(result).toMatchObject({ ok: false, code: "INVALID_JSON" });
    expect(model).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/ai/actions/[id]/email-draft", () => {
  const id = "0b6f4a52-9d3e-4c52-8d1a-2f6a3c0e9a11";
  const call = () => POST(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ id }) });
  const proposal = { id, type: "CUSTOMER_EMAIL", status: "PROPOSED", payload: { email_goal: "Recordar" }, entity_type: "invoice", entity_id: "i1", url: "/sales/invoices/i1" };

  beforeEach(() => {
    vi.resetAllMocks();
    getCurrentUserAndProfile.mockResolvedValue({ user: { id: "u" }, profile: { role: "ADMIN" } });
    readAiConfig.mockReturnValue({ ok: true, config: { provider: "openrouter", apiKey: "k", model: "m", fallbackModel: null, timeoutMs: 1000 } });
    getProposal.mockResolvedValue(proposal);
    loadEmailRecord.mockResolvedValue({ kind: "customer", company_name: "T", customer_name: "Ana" });
    createAgentStore.mockReturnValue({ startRun: async () => "run-1", finishRun: async () => {} });
    callModel.mockResolvedValue(ok(validDraft));
  });

  it("rejects non-admins", async () => {
    getCurrentUserAndProfile.mockResolvedValue({ user: { id: "u" }, profile: { role: "EMPLOYEE" } });
    expect((await call()).status).toBe(403);
  });

  it("returns the draft for a PROPOSED customer email", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ subject: "Recordatorio de la factura INV-1", body: "Estimado cliente, ..." });
    expect(createAgentStore).toHaveBeenCalledWith(expect.anything(), "customer_email");
    expect(saveEmailDraft).toHaveBeenCalledWith(expect.anything(), id, expect.objectContaining({ subject: expect.any(String) }));
  });

  it("not PROPOSED -> 409", async () => {
    getProposal.mockResolvedValue({ ...proposal, status: "EXECUTED" });
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Esta acción ya no está disponible; vuelve a cargar la página." });
    expect(callModel).not.toHaveBeenCalled();
  });

  it("another action type -> 409", async () => {
    getProposal.mockResolvedValue({ ...proposal, type: "FOLLOWUP_TASK" });
    expect((await call()).status).toBe(409);
  });

  it("unknown proposal -> 404", async () => {
    getProposal.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
  });

  it("maps a model failure to 502", async () => {
    callModel.mockRejectedValue(new ModelError("UNAVAILABLE", "down"));
    expect((await call()).status).toBe(502);
  });
});
