import "server-only";

export type AiProvider = "openrouter" | "google";

export type AiConfig = { provider: AiProvider; apiKey: string; model: string; fallbackModel: string | null; timeoutMs: number };

/** Key variable and default model per provider. Google has no default model: ids change, pick one in AI Studio. */
const PROVIDERS: Record<AiProvider, { keyVar: string; defaultModel: string | null }> = {
  openrouter: { keyVar: "OPENROUTER_API_KEY", defaultModel: "openrouter/free" },
  google: { keyVar: "GEMINI_API_KEY", defaultModel: null },
};
const DEFAULT_TIMEOUT_MS = 45000;

export function readAiConfig(
  env: NodeJS.ProcessEnv = process.env,
): { ok: true; config: AiConfig } | { ok: false; message: string } {
  if (env.AI_ENABLED !== "true") return { ok: false, message: "El agente IA está desactivado." };
  const provider = env.AI_PROVIDER?.trim() || "openrouter";
  if (!Object.hasOwn(PROVIDERS, provider)) return { ok: false, message: "AI_PROVIDER no es válido." };
  const { keyVar, defaultModel } = PROVIDERS[provider as AiProvider];
  const apiKey = env[keyVar]?.trim() ?? "";
  if (!apiKey) return { ok: false, message: `Falta configurar ${keyVar}.` };

  const model = env.AI_MODEL?.trim() || defaultModel;
  if (!model) return { ok: false, message: "Falta configurar AI_MODEL." };
  const fallback = env.AI_FALLBACK_MODEL?.trim() || null;
  const timeout = Number(env.AI_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(timeout) && timeout > 0 ? Math.min(55000, Math.max(5000, timeout)) : DEFAULT_TIMEOUT_MS;

  return {
    ok: true,
    config: { provider: provider as AiProvider, apiKey, model, fallbackModel: fallback === model ? null : fallback, timeoutMs },
  };
}
