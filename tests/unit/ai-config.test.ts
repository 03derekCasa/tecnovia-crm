import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { maskKey, readAiConfig } from "@/lib/ai/config";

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

  it("defaults model to openrouter/free and timeout 45000", () => {
    expect(readAiConfig(base)).toEqual({
      ok: true,
      config: { apiKey: "sk-or-secret-1234", model: "openrouter/free", fallbackModel: null, timeoutMs: 45000 },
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

describe("maskKey", () => {
  it("never shows the full key", () => {
    const masked = maskKey("sk-or-secret-1234");
    expect(masked).toBe("sk-…1234");
    expect(masked).not.toContain("secret");
  });
});
