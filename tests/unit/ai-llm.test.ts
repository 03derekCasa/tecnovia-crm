import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { AiConfig } from "@/lib/ai/config";
import { callModel, callModelWithDocument, ModelError } from "@/lib/ai/services/llm";

const config: AiConfig = { provider: "openrouter", apiKey: "sk-or-secret-1234", model: "m/one", fallbackModel: null, timeoutMs: 5000 };
const messages = [{ role: "user" as const, content: "hola" }];

const okBody = {
  model: "m/served",
  choices: [{ message: { content: '{"a":1}' } }],
  usage: { prompt_tokens: 11, completion_tokens: 7 },
};

function fakeFetch(status: number, body: unknown) {
  return vi.fn(async () =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

async function kindOf(fetchImpl: typeof fetch, cfg: AiConfig = config) {
  try {
    await callModel({ config: cfg, model: "m/one", messages, fetchImpl });
  } catch (e) {
    expect(e).toBeInstanceOf(ModelError);
    return e as ModelError;
  }
  throw new Error("expected ModelError");
}

describe("callModel", () => {
  it("sends model, json_object and bearer header", async () => {
    const f = fakeFetch(200, okBody);
    await callModel({ config, model: "m/one", messages, fetchImpl: f });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer sk-or-secret-1234",
      "Content-Type": "application/json",
      "X-Title": "Tecnovia CRM",
    });
    expect(JSON.parse(init.body as string)).toEqual({
      model: "m/one",
      messages,
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_completion_tokens: 4000,
      reasoning: { effort: "low", exclude: true },
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns text, model and tokens", async () => {
    const r = await callModel({ config, model: "m/one", messages, fetchImpl: fakeFetch(200, okBody) });
    expect(r).toEqual({ text: '{"a":1}', model: "m/served", inputTokens: 11, outputTokens: 7 });
  });

  it("defaults usage to 0 and model to the requested one", async () => {
    const r = await callModel({
      config,
      model: "m/one",
      messages,
      fetchImpl: fakeFetch(200, { choices: [{ message: { content: "x" } }] }),
    });
    expect(r).toEqual({ text: "x", model: "m/one", inputTokens: 0, outputTokens: 0 });
  });

  it("google sends its own URL and body without OpenRouter fields", async () => {
    const f = fakeFetch(200, okBody);
    await callModel({ config: { ...config, provider: "google", apiKey: "g-key" }, model: "gemini-x", messages, fetchImpl: f });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    expect(init.headers).toEqual({ Authorization: "Bearer g-key", "Content-Type": "application/json" });
    expect(JSON.parse(init.body as string)).toEqual({
      model: "gemini-x",
      messages,
      temperature: 0.2,
      max_tokens: 4000,
      reasoning_effort: "low",
    });
  });

  it("reads and redacts the message of an array-shaped error body", async () => {
    const f = fakeFetch(429, [{ error: { code: 429, message: `quota exceeded for ${config.apiKey}` } }]);
    const e = await kindOf(f, { ...config, provider: "google" });
    expect(e.kind).toBe("UNAVAILABLE");
    expect(e.message).toContain("quota exceeded for [redacted]");
    expect(e.message).not.toContain(config.apiKey);
  });

  it("401 is AUTH", async () => {
    const e = await kindOf(fakeFetch(401, { error: { code: 401, message: "bad key" } }));
    expect(e.kind).toBe("AUTH");
    expect(e.status).toBe(401);
  });

  it("400 about the API key is AUTH, other 400 is BAD_RESPONSE", async () => {
    const e = await kindOf(fakeFetch(400, [{ error: { code: 400, message: "API key not valid. Please pass a valid API key." } }]));
    expect(e.kind).toBe("AUTH");
    expect((await kindOf(fakeFetch(400, { error: { message: "bad request" } }))).kind).toBe("BAD_RESPONSE");
  });

  it("403 is UNAVAILABLE (model restriction, not a bad key)", async () => {
    const e = await kindOf(fakeFetch(403, { error: { message: "only available on agentic harnesses" } }));
    expect(e.kind).toBe("UNAVAILABLE");
    expect(e.status).toBe(403);
  });

  it("429 and 503 are UNAVAILABLE", async () => {
    expect((await kindOf(fakeFetch(429, { error: { message: "rate" } }))).kind).toBe("UNAVAILABLE");
    expect((await kindOf(fakeFetch(503, "down"))).kind).toBe("UNAVAILABLE");
  });

  it("402 and 529 are UNAVAILABLE, 400 is BAD_RESPONSE", async () => {
    expect((await kindOf(fakeFetch(402, {}))).kind).toBe("UNAVAILABLE");
    expect((await kindOf(fakeFetch(529, {}))).kind).toBe("UNAVAILABLE");
    expect((await kindOf(fakeFetch(400, {}))).kind).toBe("BAD_RESPONSE");
  });

  it("network TypeError is UNAVAILABLE", async () => {
    const f = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect((await kindOf(f)).kind).toBe("UNAVAILABLE");
  });

  it("timeout is TIMEOUT", async () => {
    const f = vi.fn(async () => {
      throw new DOMException("", "TimeoutError");
    }) as unknown as typeof fetch;
    expect((await kindOf(f)).kind).toBe("TIMEOUT");
  });

  it("a timeout while reading the body is TIMEOUT", async () => {
    const f = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: () => Promise.reject(new DOMException("", "TimeoutError")),
    })) as unknown as typeof fetch;
    expect((await kindOf(f)).kind).toBe("TIMEOUT");
  });

  it("non-JSON body is BAD_RESPONSE", async () => {
    expect((await kindOf(fakeFetch(200, "<html>nope</html>"))).kind).toBe("BAD_RESPONSE");
  });

  it("missing or null content is UNAVAILABLE so the fallback can run", async () => {
    expect((await kindOf(fakeFetch(200, { choices: [] }))).kind).toBe("UNAVAILABLE");
    expect((await kindOf(fakeFetch(200, { choices: [{ message: { content: null } }] }))).kind).toBe("UNAVAILABLE");
  });

  it("non-text content is BAD_RESPONSE", async () => {
    expect((await kindOf(fakeFetch(200, { choices: [{ message: { content: { a: 1 } } }] }))).kind).toBe("BAD_RESPONSE");
  });

  it("empty answer text is UNAVAILABLE so the fallback can run", async () => {
    for (const content of ["", "  \n"]) {
      expect((await kindOf(fakeFetch(200, { choices: [{ message: { content } }] }))).kind).toBe("UNAVAILABLE");
    }
  });

  it("200 with error object is BAD_RESPONSE", async () => {
    const e = await kindOf(fakeFetch(200, { error: { code: 500, message: "provider failed" } }));
    expect(e.kind).toBe("BAD_RESPONSE");
  });

  it("error message does not contain the api key", async () => {
    const e = await kindOf(fakeFetch(401, { error: { message: `invalid key ${config.apiKey}` } }));
    expect(e.message).not.toContain(config.apiKey);
  });
});

describe("callModelWithDocument", () => {
  const google: AiConfig = { ...config, provider: "google", apiKey: "g-secret-9876" };
  const document = { data: new Uint8Array([37, 80, 68, 70]), mimeType: "application/pdf" as const, fileName: "inv.pdf" };
  const googleOk = {
    candidates: [{ content: { parts: [{ text: '{"a":' }, { text: "1}" }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 21, candidatesTokenCount: 9 },
    modelVersion: "gemini-served",
  };

  const call = (cfg: AiConfig, fetchImpl: typeof fetch) =>
    callModelWithDocument({ config: cfg, model: "gemini-x", system: "sys", prompt: "extract", document, fetchImpl });

  async function kindOfDoc(fetchImpl: typeof fetch, cfg: AiConfig = google) {
    try {
      await call(cfg, fetchImpl);
    } catch (e) {
      expect(e).toBeInstanceOf(ModelError);
      return e as ModelError;
    }
    throw new Error("expected ModelError");
  }

  it("google document request uses generateContent with inline pdf", async () => {
    const f = fakeFetch(200, googleOk);
    await call(google, f);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe(google.apiKey);
    expect(headers.Authorization).toBeUndefined();
    expect(JSON.parse(init.body as string)).toEqual({
      systemInstruction: { parts: [{ text: "sys" }] },
      contents: [{ role: "user", parts: [{ inline_data: { mime_type: "application/pdf", data: "JVBERg==" } }, { text: "extract" }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 8000, responseMimeType: "application/json" },
    });
  });

  it("google document response joins parts and reads usage", async () => {
    expect(await call(google, fakeFetch(200, googleOk))).toEqual({
      text: '{"a":1}',
      model: "gemini-served",
      inputTokens: 21,
      outputTokens: 9,
    });
  });

  it("google document response skips thought parts and defaults model and usage", async () => {
    const body = { candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: "{}" }] } }] };
    expect(await call(google, fakeFetch(200, body))).toEqual({ text: "{}", model: "gemini-x", inputTokens: 0, outputTokens: 0 });
  });

  it("google document with no text is UNAVAILABLE", async () => {
    expect((await kindOfDoc(fakeFetch(200, { candidates: [{ finishReason: "MAX_TOKENS" }] }))).kind).toBe("UNAVAILABLE");
  });

  it("openrouter document request sends a file part", async () => {
    const f = fakeFetch(200, okBody);
    const res = await call(config, f);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${config.apiKey}`);
    const body = JSON.parse(init.body as string);
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      {
        role: "user",
        content: [
          { type: "file", file: { filename: "inv.pdf", file_data: "data:application/pdf;base64,JVBERg==" } },
          { type: "text", text: "extract" },
        ],
      },
    ]);
    expect(res.text).toBe('{"a":1}');
  });

  it("document call redacts the key in errors", async () => {
    for (const cfg of [google, config]) {
      const e = await kindOfDoc(fakeFetch(401, [{ error: { message: `bad key ${cfg.apiKey}` } }]), cfg);
      expect(e.kind).toBe("AUTH");
      expect(e.message).not.toContain(cfg.apiKey);
    }
  });

  it("document call maps 429 to UNAVAILABLE and timeout to TIMEOUT", async () => {
    expect((await kindOfDoc(fakeFetch(429, { error: { message: "quota" } }))).kind).toBe("UNAVAILABLE");
    const f = vi.fn(async () => {
      throw new DOMException("", "TimeoutError");
    }) as unknown as typeof fetch;
    expect((await kindOfDoc(f)).kind).toBe("TIMEOUT");
  });
});
