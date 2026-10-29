import "server-only";

export type AiConfig = { apiKey: string; model: string; fallbackModel: string | null; timeoutMs: number };

const DEFAULT_MODEL = "openrouter/free";
const DEFAULT_TIMEOUT_MS = 45000;

export function readAiConfig(
  env: NodeJS.ProcessEnv = process.env,
): { ok: true; config: AiConfig } | { ok: false; message: string } {
  if (env.AI_ENABLED !== "true") return { ok: false, message: "El agente IA está desactivado." };
  const apiKey = env.OPENROUTER_API_KEY?.trim() ?? "";
  if (!apiKey) return { ok: false, message: "Falta configurar OPENROUTER_API_KEY." };

  const model = env.AI_MODEL?.trim() || DEFAULT_MODEL;
  const fallback = env.AI_FALLBACK_MODEL?.trim() || null;
  const timeout = Number(env.AI_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(timeout) && timeout > 0 ? Math.min(55000, Math.max(5000, timeout)) : DEFAULT_TIMEOUT_MS;

  return {
    ok: true,
    config: { apiKey, model, fallbackModel: fallback === model ? null : fallback, timeoutMs },
  };
}

export function maskKey(key: string): string {
  return `sk-…${key.slice(-4)}`;
}
