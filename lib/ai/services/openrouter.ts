import "server-only";

import type { AiConfig } from "@/lib/ai/config";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export type ModelResponse = { text: string; model: string; inputTokens: number; outputTokens: number };
export type ModelErrorKind = "AUTH" | "UNAVAILABLE" | "TIMEOUT" | "BAD_RESPONSE";

export class ModelError extends Error {
  constructor(
    public kind: ModelErrorKind,
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "ModelError";
  }
}

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

type OpenRouterBody = {
  model?: string;
  choices?: { message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
};

// AbortSignal.timeout also aborts while the body is being read.
const isTimeout = (e: unknown) => e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");

function kindForStatus(status: number): ModelErrorKind {
  if (status === 401) return "AUTH";
  if (status === 402 || status === 403 || status === 404 || status === 408 || status === 429 || status >= 500) return "UNAVAILABLE";
  return "BAD_RESPONSE";
}

export async function callModel(input: {
  config: AiConfig;
  model: string;
  messages: ChatMessage[];
  fetchImpl?: typeof fetch;
}): Promise<ModelResponse> {
  const { config, model, messages, fetchImpl = fetch } = input;
  // Provider messages may echo credentials; never let the key reach an error message.
  const redact = (text: string) => text.split(config.apiKey).join("[redacted]");

  let res: Response;
  try {
    res = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "X-Title": "Tecnovia CRM",
      },
      body: JSON.stringify({
        model,
        messages,
        response_format: { type: "json_object" },
        temperature: 0.2,
        max_completion_tokens: 4000,
        // Reasoning models can spend the whole cap thinking; keep it short and out of the answer.
        reasoning: { effort: "low", exclude: true },
      }),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (e) {
    if (isTimeout(e)) throw new ModelError("TIMEOUT", "Model request timed out");
    throw new ModelError("UNAVAILABLE", "Model request failed");
  }

  let body: OpenRouterBody | null = null;
  try {
    body = (await res.json()) as OpenRouterBody;
  } catch (e) {
    if (isTimeout(e)) throw new ModelError("TIMEOUT", "Model request timed out");
    if (res.ok) throw new ModelError("BAD_RESPONSE", "Model returned a non-JSON body", res.status);
  }

  if (!res.ok) {
    const detail = body?.error?.message ? `: ${redact(body.error.message)}` : "";
    throw new ModelError(kindForStatus(res.status), `Model request failed with status ${res.status}${detail}`, res.status);
  }
  if (body?.error) {
    throw new ModelError("BAD_RESPONSE", `Model returned an error: ${redact(body.error.message ?? "unknown")}`, res.status);
  }

  const text = body?.choices?.[0]?.message?.content;
  // A reasoning model that runs out of tokens answers with empty content; another model may still answer.
  if (text == null || (typeof text === "string" && !text.trim())) {
    throw new ModelError("UNAVAILABLE", "Model returned no content", res.status);
  }
  if (typeof text !== "string") throw new ModelError("BAD_RESPONSE", "Model returned non-text content", res.status);

  return {
    text,
    model: body?.model ?? model,
    inputTokens: body?.usage?.prompt_tokens ?? 0,
    outputTokens: body?.usage?.completion_tokens ?? 0,
  };
}
