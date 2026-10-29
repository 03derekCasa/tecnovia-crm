import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";
import type { AiConfig } from "@/lib/ai/config";
import type { buildDailySalesContext } from "@/lib/ai/context";
import {
  formatZodIssues,
  modelBriefingSchema,
  parseModelJson,
  resolveActions,
  resolveRefs,
  type BriefingContent,
  type BriefingMetrics,
  type ModelBriefing,
  type ResolvedAction,
} from "@/lib/ai/schemas";
import { ModelError, type callModel, type ChatMessage, type ModelResponse } from "@/lib/ai/services/llm";

export type SavedBriefingInput = BriefingContent & {
  proposed_actions: ResolvedAction[];
  metrics: BriefingMetrics;
  raw_context: unknown;
  model: string;
  input_tokens: number;
  output_tokens: number;
  metadata: Record<string, unknown>;
};

export type AgentStore = {
  startRun(): Promise<string>;
  finishRun(
    runId: string,
    r: {
      status: "SUCCEEDED" | "FAILED";
      model: string | null;
      inputTokens: number;
      outputTokens: number;
      error: string | null;
      metadata: Record<string, unknown>;
    },
  ): Promise<void>;
  /** Returns the briefing_date. */
  saveBriefing(runId: string, p: SavedBriefingInput): Promise<string>;
};

export class AlreadyRunningError extends Error {}

export type AgentDeps = {
  config: AiConfig;
  store: AgentStore;
  loadContext: () => Promise<ReturnType<typeof buildDailySalesContext>>;
  callModel: typeof callModel;
  systemPrompt: string;
  trigger: "manual" | "cron";
  /** Clock in ms, injectable for tests. */
  now?: () => number;
};

export type AgentResult =
  | { ok: true; briefingDate: string; generatedAt: string }
  | { ok: false; code: "ALREADY_RUNNING" | "MODEL_FAILED" | "INVALID_JSON" | "DB_ERROR"; message: string };

export type FailCode = Extract<AgentResult, { ok: false }>["code"];

export const MODEL_FAILED_MESSAGE = "No se pudo contactar con el modelo de IA. Inténtalo más tarde.";
export const AUTH_MESSAGE = "La clave del proveedor de IA no es válida.";
const INVALID_JSON_MESSAGE = "La IA devolvió una respuesta no válida. Se mantiene el último briefing.";
const DB_ERROR_MESSAGE = "No se pudo guardar el briefing.";
const CONTEXT_MESSAGE = "No se pudieron cargar los datos del CRM.";
/** The route allows 60 s; leave headroom for the final save and the response. */
export const RUN_BUDGET_MS = 50_000;
/** A model call with less time than this left is not worth starting. */
export const MIN_CALL_MS = 5000;
export const REPAIR_PREFIX = "La respuesta no cumple el esquema. Corrige solo estos errores y devuelve únicamente el JSON:\n";

const HTTP_STATUS: Record<FailCode, number> = {
  ALREADY_RUNNING: 409,
  MODEL_FAILED: 502,
  INVALID_JSON: 502,
  DB_ERROR: 500,
};

export function statusFor(result: AgentResult): number {
  return result.ok ? 200 : HTTP_STATUS[result.code];
}

let cachedPrompt: string | null = null;

export function loadSystemPrompt(): string {
  cachedPrompt ??= readFileSync(path.join(process.cwd(), "lib/ai/prompts/daily-sales-system.txt"), "utf8");
  return cachedPrompt;
}

/** Thrown inside a run to unwind to the single failure handler. */
class RunFailure extends Error {
  constructor(
    public code: FailCode,
    public userMessage: string,
    public detail: string,
  ) {
    super(detail);
  }
}

type Parsed = { ok: true; data: ModelBriefing } | { ok: false; issues: string };

function parseBriefing(text: string): Parsed {
  let json: unknown;
  try {
    json = parseModelJson(text);
  } catch {
    return { ok: false, issues: "(root): la respuesta no es un JSON válido" };
  }
  const result = modelBriefingSchema.safeParse(json);
  return result.success ? { ok: true, data: result.data } : { ok: false, issues: formatZodIssues(result.error) };
}

export const messageOf = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export async function runDailySalesAgent(deps: AgentDeps): Promise<AgentResult> {
  const { config, store } = deps;
  const now = deps.now ?? Date.now;
  // The budget covers the whole request: run start, context load, model calls and save.
  const deadline = now() + RUN_BUDGET_MS;
  const remainingMs = () => deadline - now();

  let runId: string;
  try {
    runId = await store.startRun();
  } catch (e) {
    if (e instanceof AlreadyRunningError) return { ok: false, code: "ALREADY_RUNNING", message: e.message };
    console.error("AI daily sales: could not start run", e);
    return { ok: false, code: "DB_ERROR", message: DB_ERROR_MESSAGE };
  }

  let attempts = 0;
  let fallbackUsed = false;
  let repaired = false;
  let inputTokens = 0;
  let outputTokens = 0;
  let answeredModel: string | null = null;
  let primaryError: string | null = null;
  const metadata = () => ({ attempts, fallback_used: fallbackUsed, repaired, trigger: deps.trigger, ...(primaryError && { primary_error: primaryError }) });

  const call = async (model: string, messages: ChatMessage[]): Promise<ModelResponse> => {
    const remaining = remainingMs();
    if (remaining < MIN_CALL_MS) throw new ModelError("TIMEOUT", "Run time budget exhausted");
    attempts += 1;
    const res = await deps.callModel({ config: { ...config, timeoutMs: Math.min(config.timeoutMs, remaining) }, model, messages });
    inputTokens += res.inputTokens;
    outputTokens += res.outputTokens;
    answeredModel = res.model;
    return res;
  };

  try {
    let loaded: Awaited<ReturnType<AgentDeps["loadContext"]>>;
    try {
      loaded = await deps.loadContext();
    } catch (e) {
      throw new RunFailure("DB_ERROR", CONTEXT_MESSAGE, messageOf(e, "CONTEXT_FAILED"));
    }

    const messages: ChatMessage[] = [
      { role: "system", content: deps.systemPrompt },
      { role: "user", content: JSON.stringify(loaded.context) },
    ];

    // The repair call reuses the model that answered the first call.
    let usedModel = config.model;
    let parsed: Parsed;
    try {
      let first: ModelResponse;
      try {
        first = await call(usedModel, messages);
      } catch (e) {
        const retryable = e instanceof ModelError && (e.kind === "UNAVAILABLE" || e.kind === "TIMEOUT");
        if (!retryable || !config.fallbackModel) throw e;
        fallbackUsed = true;
        primaryError = `${e.kind}: ${e.message}`;
        console.error("AI daily sales: primary model failed, using the fallback", primaryError);
        usedModel = config.fallbackModel;
        first = await call(usedModel, messages);
      }

      parsed = parseBriefing(first.text);
      if (!parsed.ok && remainingMs() >= MIN_CALL_MS) {
        console.error("AI daily sales: model output failed validation", parsed.issues);
        repaired = true;
        const second = await call(usedModel, [
          ...messages,
          { role: "assistant", content: first.text },
          { role: "user", content: REPAIR_PREFIX + parsed.issues },
        ]);
        parsed = parseBriefing(second.text);
      }
    } catch (e) {
      if (!(e instanceof ModelError)) throw e;
      throw new RunFailure("MODEL_FAILED", e.kind === "AUTH" ? AUTH_MESSAGE : MODEL_FAILED_MESSAGE, e.message);
    }
    if (!parsed.ok) throw new RunFailure("INVALID_JSON", INVALID_JSON_MESSAGE, "INVALID_JSON");

    try {
      const briefingDate = await store.saveBriefing(runId, {
        ...resolveRefs(parsed.data, loaded.refs),
        proposed_actions: resolveActions(parsed.data.proposed_actions, loaded.refs),
        metrics: loaded.metrics,
        raw_context: loaded.context,
        model: answeredModel ?? usedModel,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        metadata: metadata(),
      });
      return { ok: true, briefingDate, generatedAt: new Date().toISOString() };
    } catch (e) {
      throw new RunFailure("DB_ERROR", DB_ERROR_MESSAGE, messageOf(e, "SAVE_FAILED"));
    }
  } catch (e) {
    const failure = e instanceof RunFailure ? e : new RunFailure("DB_ERROR", DB_ERROR_MESSAGE, messageOf(e, "UNKNOWN"));
    console.error("AI daily sales: run failed", failure.code, failure.detail);
    try {
      await store.finishRun(runId, {
        status: "FAILED",
        model: answeredModel,
        inputTokens,
        outputTokens,
        error: failure.detail,
        metadata: metadata(),
      });
    } catch (finishError) {
      console.error("AI daily sales: could not close the failed run", finishError);
    }
    return { ok: false, code: failure.code, message: failure.userMessage };
  }
}
