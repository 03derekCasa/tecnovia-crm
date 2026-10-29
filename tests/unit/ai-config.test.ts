import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { readAiConfig } from "@/lib/ai/config";

const base = { NODE_ENV: "test" as const, AI_ENABLED: "true", OPENROUTER_API_KEY: "sk-or-secret-1234" };

describe("readAiConfig", () => {
  it("is disabled when AI_ENABLED is not true", () => {
    expect(readAiConfig({ ...base, AI_ENABLED: "1" })).toEqual({ ok: false, message: "El agente IA está desactivado." });
    expect(readAiConfig({ NODE_ENV: "test" }).ok).toBe(false);
  });

  it("fails on missing key", () => {
    expect(readAiConfig({ ...base, OPENROUTER_API_KEY: "  " })).toEqual({
      ok: false,
      message: "Falta configurar OPENROUTER_API_KEY.",
    });
  });

  it("google needs GEMINI_API_KEY, not the OpenRouter key", () => {
    const google = { ...base, AI_PROVIDER: "google", AI_MODEL: "gemini-x" };
    expect(readAiConfig(google)).toEqual({ ok: false, message: "Falta configurar GEMINI_API_KEY." });
    expect(readAiConfig({ ...google, GEMINI_API_KEY: "g-key" })).toEqual({
      ok: true,
      config: { provider: "google", apiKey: "g-key", model: "gemini-x", fallbackModel: null, timeoutMs: 45000 },
    });
  });

  it("google has no default model", () => {
    expect(readAiConfig({ ...base, AI_PROVIDER: "google", GEMINI_API_KEY: "g-key" })).toEqual({
      ok: false,
      message: "Falta configurar AI_MODEL.",
    });
  });

  it("rejects an unknown provider", () => {
    for (const AI_PROVIDER of ["azure", "toString"]) {
      expect(readAiConfig({ ...base, AI_PROVIDER })).toEqual({ ok: false, message: "AI_PROVIDER no es válido." });
    }
  });

  it("defaults model to openrouter/free and timeout 45000", () => {
    expect(readAiConfig(base)).toEqual({
      ok: true,
      config: { provider: "openrouter", apiKey: "sk-or-secret-1234", model: "openrouter/free", fallbackModel: null, timeoutMs: 45000 },
    });
  });

  it("clamps timeout", () => {
    const t = (v: string) => {
      const r = readAiConfig({ ...base, AI_TIMEOUT_MS: v });
      return r.ok ? r.config.timeoutMs : null;
    };
    expect(t("1000")).toBe(5000);
    expect(t("999999")).toBe(55000);
    expect(t("20000")).toBe(20000);
    expect(t("abc")).toBe(45000);
  });

  it("fallback equal to model is null", () => {
    const f = (env: Record<string, string>) => {
      const r = readAiConfig({ ...base, ...env });
      return r.ok ? r.config.fallbackModel : "ERR";
    };
    expect(f({ AI_FALLBACK_MODEL: "x/y" })).toBe("x/y");
    expect(f({ AI_FALLBACK_MODEL: "" })).toBeNull();
    expect(f({ AI_MODEL: "a/b", AI_FALLBACK_MODEL: "a/b" })).toBeNull();
    expect(f({ AI_FALLBACK_MODEL: "openrouter/free" })).toBeNull();
  });
});
