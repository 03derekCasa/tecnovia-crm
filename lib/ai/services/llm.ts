import "server-only";

import type { AiConfig, AiProvider } from "@/lib/ai/config";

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

type ProviderRequest = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

// One entry per provider; everything else (timeout, errors, redaction, parsing) is shared.
// Google's OpenAI-compatible docs do not list `response_format: json_object`, so it is not sent there:
// the Zod validation and the single repair call cover malformed JSON.
const PROVIDER_REQUESTS: Record<AiProvider, (apiKey: string) => ProviderRequest> = {
  openrouter: (apiKey) => ({
    url: "https://openrouter.ai/api/v1/chat/completions",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "Tecnovia CRM" },
    body: {
      response_format: { type: "json_object" },
      max_completion_tokens: 4000,
      // Reasoning models can spend the whole cap thinking; keep it short and out of the answer.
      reasoning: { effort: "low", exclude: true },
    },
  }),
  google: (apiKey) => ({
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: { max_tokens: 4000, reasoning_effort: "low" },
  }),
};

type ProviderError = { message?: string };

// Union of the OpenAI-compatible chat shape and Google's native generateContent shape.
type ProviderBody = {
  model?: string;
  choices?: { message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  modelVersion?: string;
  error?: ProviderError;
};

type Extracted = { text: unknown; model?: string; inputTokens?: number; outputTokens?: number };
type Extract = (body: ProviderBody | null) => Extracted;

const extractChat: Extract = (body) => ({
  text: body?.choices?.[0]?.message?.content,
  model: body?.model,
  inputTokens: body?.usage?.prompt_tokens,
  outputTokens: body?.usage?.completion_tokens,
});

// Thinking models may return `thought` parts; only the answer parts are joined.
const extractGoogleNative: Extract = (body) => {
  const parts = (body?.candidates?.[0]?.content?.parts ?? []).filter((p) => p.thought !== true && typeof p.text === "string");
  return {
    text: parts.length ? parts.map((p) => p.text).join("") : undefined,
    model: body?.modelVersion,
    inputTokens: body?.usageMetadata?.promptTokenCount,
    outputTokens: body?.usageMetadata?.candidatesTokenCount,
  };
};

// AbortSignal.timeout also aborts while the body is being read.
const isTimeout = (e: unknown) => e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");

// Google answers an invalid key with 400 "API key not valid" instead of 401.
function kindForStatus(status: number, message: string | undefined): ModelErrorKind {
  if (status === 401 || (status === 400 && /api key/i.test(message ?? ""))) return "AUTH";
  if (status === 402 || status === 403 || status === 404 || status === 408 || status === 429 || status >= 500) return "UNAVAILABLE";
  return "BAD_RESPONSE";
}

// Shared fetch, timeout, error mapping, key redaction and empty-content handling.
async function requestModel(
  config: AiConfig,
  model: string,
  request: ProviderRequest,
  extract: Extract,
  fetchImpl: typeof fetch,
): Promise<ModelResponse> {
  // Provider messages may echo credentials; never let the key reach an error message.
  const redact = (text: string) => text.split(config.apiKey).join("[redacted]");

  let res: Response;
  try {
    res = await fetchImpl(request.url, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (e) {
    if (isTimeout(e)) throw new ModelError("TIMEOUT", "Model request timed out");
    throw new ModelError("UNAVAILABLE", "Model request failed");
  }

  let body: ProviderBody | null = null;
  try {
    const json = (await res.json()) as ProviderBody | ProviderBody[];
    // Google error bodies can be wrapped in an array: [{ error: { ... } }].
    body = Array.isArray(json) ? (json[0] ?? null) : json;
  } catch (e) {
    if (isTimeout(e)) throw new ModelError("TIMEOUT", "Model request timed out");
    if (res.ok) throw new ModelError("BAD_RESPONSE", "Model returned a non-JSON body", res.status);
  }

  if (!res.ok) {
    const detail = body?.error?.message ? `: ${redact(body.error.message)}` : "";
    throw new ModelError(kindForStatus(res.status, body?.error?.message), `Model request failed with status ${res.status}${detail}`, res.status);
  }
  if (body?.error) {
    throw new ModelError("BAD_RESPONSE", `Model returned an error: ${redact(body.error.message ?? "unknown")}`, res.status);
  }

  const { text, ...meta } = extract(body);
  // A reasoning model that runs out of tokens answers with empty content; another model may still answer.
  if (text == null || (typeof text === "string" && !text.trim())) {
    throw new ModelError("UNAVAILABLE", "Model returned no content", res.status);
  }
  if (typeof text !== "string") throw new ModelError("BAD_RESPONSE", "Model returned non-text content", res.status);

  return {
    text,
    model: meta.model ?? model,
    inputTokens: meta.inputTokens ?? 0,
    outputTokens: meta.outputTokens ?? 0,
  };
}

// OpenAI-compatible chat request (OpenRouter and Google's compat endpoint).
function chatRequest(config: AiConfig, model: string, messages: unknown[]): ProviderRequest {
  const request = PROVIDER_REQUESTS[config.provider](config.apiKey);
  return { ...request, body: { model, messages, temperature: 0.2, ...request.body } };
}

export function callModel(input: {
  config: AiConfig;
  model: string;
  messages: ChatMessage[];
  fetchImpl?: typeof fetch;
}): Promise<ModelResponse> {
  const { config, model, messages, fetchImpl = fetch } = input;
  return requestModel(config, model, chatRequest(config, model, messages), extractChat, fetchImpl);
}

// Sends one document (PDF) plus a prompt. Google uses its native generateContent endpoint, which
// accepts inline PDFs; OpenRouter uses the chat endpoint with a `file` content part.
export function callModelWithDocument(input: {
  config: AiConfig;
  model: string;
  system: string;
  prompt: string;
  document: { data: Uint8Array; mimeType: "application/pdf"; fileName: string };
  fetchImpl?: typeof fetch;
}): Promise<ModelResponse> {
  const { config, model, system, prompt, document, fetchImpl = fetch } = input;
  const base64 = Buffer.from(document.data).toString("base64");

  if (config.provider === "google") {
    const request: ProviderRequest = {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      headers: { "x-goog-api-key": config.apiKey, "Content-Type": "application/json" },
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ inline_data: { mime_type: document.mimeType, data: base64 } }, { text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 8000, responseMimeType: "application/json" },
      },
    };
    return requestModel(config, model, request, extractGoogleNative, fetchImpl);
  }

  const messages = [
    { role: "system", content: system },
    {
      role: "user",
      content: [
        { type: "file", file: { filename: document.fileName, file_data: `data:${document.mimeType};base64,${base64}` } },
        { type: "text", text: prompt },
      ],
    },
  ];
  return requestModel(config, model, chatRequest(config, model, messages), extractChat, fetchImpl);
}
