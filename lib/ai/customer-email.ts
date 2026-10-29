import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";
import type { z } from "zod";
import type { AiConfig } from "@/lib/ai/config";
import {
  AlreadyRunningError,
  AUTH_MESSAGE,
  messageOf,
  MIN_CALL_MS,
  MODEL_FAILED_MESSAGE,
  REPAIR_PREFIX,
  RUN_BUDGET_MS,
  type AgentStore,
  type FailCode,
} from "@/lib/ai/daily-sales-agent";
import { formatZodIssues, parseModelJson } from "@/lib/ai/schemas";
import { ModelError, type callModel, type ChatMessage, type ModelResponse } from "@/lib/ai/services/llm";
import { formatMoney } from "@/lib/sales/money";
import { formatDocumentDate } from "@/lib/sales/status";
import { customerEmailInputSchema } from "@/lib/validations/ai-actions";

/** The draft the model returns fits the editor and approve_ai_action. */
export const emailDraftSchema = customerEmailInputSchema;
export type EmailDraft = z.infer<typeof emailDraftSchema>;

export const PROPOSAL_UNAVAILABLE_MESSAGE = "Esta acción ya no está disponible; vuelve a cargar la página.";

/** Thrown by `saveDraft` when the proposal was decided or superseded (e.g. by a regenerated briefing) meanwhile. */
export class ProposalUnavailableError extends Error {}

/**
 * Records the model may know about. Contact data (email, phone, address) is never part of these types:
 * the fact sheet is built by picking fields, so extra columns on a row cannot leak into the prompt.
 */
export type EmailRecord = { company_name: string | null } & (
  | { kind: "invoice"; number: string; total: number | string; amount_due: number | string; due_date: string; customer_name: string | null }
  | { kind: "quote"; number: string; total: number | string; valid_until: string; customer_name: string | null }
  | { kind: "order"; number: string; total: number | string; customer_name: string | null }
  | { kind: "customer"; customer_name: string | null }
);

export type EmailFacts = {
  company: string | null;
  customer: string | null;
  document?: {
    type: "factura" | "presupuesto" | "pedido";
    number: string;
    total: string;
    amount_due?: string;
    due_date?: string;
    valid_until?: string;
  };
};


/** Amounts and dates go out already formatted for Spain, so the model only copies them. */
export function buildEmailFacts(record: EmailRecord): EmailFacts {
  const facts: EmailFacts = { company: record.company_name, customer: record.customer_name };
  switch (record.kind) {
    case "invoice":
      facts.document = {
        type: "factura",
        number: record.number,
        total: formatMoney(record.total),
        amount_due: formatMoney(record.amount_due),
        due_date: formatDocumentDate(record.due_date),
      };
      break;
    case "quote":
      facts.document = { type: "presupuesto", number: record.number, total: formatMoney(record.total), valid_until: formatDocumentDate(record.valid_until) };
      break;
    case "order":
      facts.document = { type: "pedido", number: record.number, total: formatMoney(record.total) };
      break;
  }
  return facts;
}

export function loadEmailPrompt(): string {
  return readFileSync(path.join(process.cwd(), "lib/ai/prompts/customer-email-system.txt"), "utf8");
}

export type EmailDraftDeps = {
  config: AiConfig;
  /** Run logging under the `customer_email` agent. */
  store: Pick<AgentStore, "startRun" | "finishRun">;
  saveDraft: (draft: EmailDraft) => Promise<void>;
  callModel: typeof callModel;
  systemPrompt: string;
  facts: EmailFacts;
  goal: string;
  proposalId: string;
  /** Clock in ms, injectable for tests. */
  now?: () => number;
};

export type EmailDraftResult =
  | { ok: true; draft: EmailDraft }
  | { ok: false; code: FailCode; message: string };

const ALREADY_RUNNING_MESSAGE = "Ya se está preparando un borrador. Inténtalo en unos minutos.";
const INVALID_JSON_MESSAGE = "La IA devolvió una respuesta no válida. Inténtalo de nuevo.";
const SAVE_MESSAGE = "No se pudo guardar el borrador.";

type Parsed = { ok: true; data: EmailDraft } | { ok: false; issues: string };

function parseDraft(text: string): Parsed {
  let json: unknown;
  try {
    json = parseModelJson(text);
  } catch {
    return { ok: false, issues: "(root): la respuesta no es un JSON válido" };
  }
  const result = emailDraftSchema.safeParse(json);
  return result.success ? { ok: true, data: result.data } : { ok: false, issues: formatZodIssues(result.error) };
}

/** One model call plus one repair, inside the same time budget as the daily briefing. */
export async function draftCustomerEmail(deps: EmailDraftDeps): Promise<EmailDraftResult> {
  const { config, store } = deps;
  const now = deps.now ?? Date.now;
  const deadline = now() + RUN_BUDGET_MS;
  const remainingMs = () => deadline - now();

  let runId: string;
  try {
    runId = await store.startRun();
  } catch (e) {
    if (e instanceof AlreadyRunningError) return { ok: false, code: "ALREADY_RUNNING", message: ALREADY_RUNNING_MESSAGE };
    console.error("AI customer email: could not start run", e);
    return { ok: false, code: "DB_ERROR", message: SAVE_MESSAGE };
  }

  let attempts = 0;
  let repaired = false;
  let inputTokens = 0;
  let outputTokens = 0;
  let answeredModel: string | null = null;
  const metadata = () => ({ attempts, repaired, proposal_id: deps.proposalId });

  const call = async (messages: ChatMessage[]): Promise<ModelResponse> => {
    const remaining = remainingMs();
    if (remaining < MIN_CALL_MS) throw new ModelError("TIMEOUT", "Run time budget exhausted");
    attempts += 1;
    const res = await deps.callModel({ config: { ...config, timeoutMs: Math.min(config.timeoutMs, remaining) }, model: config.model, messages });
    inputTokens += res.inputTokens;
    outputTokens += res.outputTokens;
    answeredModel = res.model;
    return res;
  };

  const finish = (status: "SUCCEEDED" | "FAILED", error: string | null) =>
    store.finishRun(runId, { status, model: answeredModel, inputTokens, outputTokens, error, metadata: metadata() });

  const fail = async (code: FailCode, message: string, detail: string): Promise<EmailDraftResult> => {
    console.error("AI customer email: run failed", code, detail);
    try {
      await finish("FAILED", detail);
    } catch (e) {
      console.error("AI customer email: could not close the failed run", e);
    }
    return { ok: false, code, message };
  };

  try {
    const messages: ChatMessage[] = [
      { role: "system", content: deps.systemPrompt },
      { role: "user", content: JSON.stringify({ goal: deps.goal, facts: deps.facts }) },
    ];

    let parsed: Parsed;
    try {
      const first = await call(messages);
      parsed = parseDraft(first.text);
      if (!parsed.ok && remainingMs() >= MIN_CALL_MS) {
        console.error("AI customer email: model output failed validation", parsed.issues);
        repaired = true;
        const second = await call([
          ...messages,
          { role: "assistant", content: first.text },
          { role: "user", content: REPAIR_PREFIX + parsed.issues },
        ]);
        parsed = parseDraft(second.text);
      }
    } catch (e) {
      if (!(e instanceof ModelError)) throw e;
      return await fail("MODEL_FAILED", e.kind === "AUTH" ? AUTH_MESSAGE : MODEL_FAILED_MESSAGE, e.message);
    }
    if (!parsed.ok) return await fail("INVALID_JSON", INVALID_JSON_MESSAGE, "INVALID_JSON");

    await deps.saveDraft(parsed.data);
    try {
      await finish("SUCCEEDED", null);
    } catch (e) {
      // The draft is saved; a run left open is closed as STALE by the next start.
      console.error("AI customer email: could not close the run", e);
    }
    return { ok: true, draft: parsed.data };
  } catch (e) {
    const message = e instanceof ProposalUnavailableError ? PROPOSAL_UNAVAILABLE_MESSAGE : SAVE_MESSAGE;
    return await fail("DB_ERROR", message, messageOf(e, "UNKNOWN"));
  }
}
