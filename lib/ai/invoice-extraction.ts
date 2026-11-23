import "server-only";

import { readFileSync } from "node:fs";
import path from "node:path";
import Decimal from "decimal.js";
import { z } from "zod";
import type { AiConfig } from "@/lib/ai/config";
import { MIN_CALL_MS, REPAIR_PREFIX, RUN_BUDGET_MS } from "@/lib/ai/daily-sales-agent";
import { formatZodIssues, parseModelJson } from "@/lib/ai/schemas";
import { ModelError, type callModelWithDocument } from "@/lib/ai/services/llm";
import { computeTotals, type LineInput } from "@/lib/sales/money";

/** More lines than this is a model mistake (or a hostile document); it goes through the repair path. */
const MAX_LINES = 200;

const text = z
  .string()
  .nullable()
  .default(null)
  .transform((v) => v?.trim() || null);
const amount = z.number().finite().nullable().default(null);
const isoDate = z.iso.date().nullable().default(null).catch(null);
const currency = z
  .string()
  .transform((v) => v.trim().toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{3}$/))
  .nullable()
  .default(null)
  .catch(null);

/** A nested object the model may omit or send as null: it always ends up with every field present. */
function section<T extends z.ZodRawShape>(shape: T) {
  const object = z.object(shape);
  return object.nullish().transform((v) => v ?? object.parse({}));
}

export const invoiceExtractionSchema = z.object({
  number: text,
  issueDate: isoDate,
  dueDate: isoDate,
  currency,
  customer: section({ name: text, taxId: text, address: text, email: text, phone: text }),
  lines: z
    .array(z.object({ description: text, quantity: amount, unitPrice: amount, discountPercent: amount, taxRate: amount }))
    .max(MAX_LINES)
    .nullish()
    .transform((v) => v ?? []),
  printedTotals: section({ subtotal: amount, taxTotal: amount, total: amount }),
  withholding: section({ rate: amount, amount }),
  notes: text,
});
export type InvoiceExtraction = z.infer<typeof invoiceExtractionSchema>;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

/** Deeply frozen: callers copy it before editing. */
export const EMPTY_EXTRACTION: InvoiceExtraction = deepFreeze(invoiceExtractionSchema.parse({}));

export function loadInvoicePrompt(): string {
  return readFileSync(path.join(process.cwd(), "lib/ai/prompts/invoice-extraction-system.txt"), "utf8");
}

const USER_PROMPT = "Extract the invoice data from the attached PDF.";

export type ExtractionResult =
  | { ok: true; extraction: InvoiceExtraction; model: string; inputTokens: number; outputTokens: number }
  | { ok: false; error: string; model: string | null; inputTokens: number; outputTokens: number };

export type ExtractionDeps = {
  config: AiConfig;
  callModel: typeof callModelWithDocument;
  document: Uint8Array;
  fileName: string;
  /** Clock in ms, injectable for tests. */
  now?: () => number;
};

type Parsed = { ok: true; data: InvoiceExtraction } | { ok: false; issues: string };
type Answer = Parsed & { model: string };

function parseExtraction(raw: string): Parsed {
  let json: unknown;
  try {
    json = parseModelJson(raw);
  } catch {
    return { ok: false, issues: "(root): la respuesta no es un JSON válido" };
  }
  const result = invoiceExtractionSchema.safeParse(json);
  return result.success ? { ok: true, data: result.data } : { ok: false, issues: formatZodIssues(result.error) };
}

/** Primary model with one repair call, then the fallback model once, all inside one time budget. Never throws. */
export async function extractInvoice(deps: ExtractionDeps): Promise<ExtractionResult> {
  const { config } = deps;
  const now = deps.now ?? Date.now;

  let inputTokens = 0;
  let outputTokens = 0;
  let answeredModel: string | null = null;
  const failure = (error: string): ExtractionResult => ({ ok: false, error, model: answeredModel, inputTokens, outputTokens });

  try {
    const deadline = now() + RUN_BUDGET_MS;
    const system = loadInvoicePrompt();
    const document = { data: deps.document, mimeType: "application/pdf" as const, fileName: deps.fileName };

    const call = async (model: string, prompt: string): Promise<Answer> => {
      const remaining = deadline - now();
      if (remaining < MIN_CALL_MS) throw new ModelError("TIMEOUT", "Run time budget exhausted");
      const res = await deps.callModel({ config: { ...config, timeoutMs: Math.min(config.timeoutMs, remaining) }, model, system, prompt, document });
      inputTokens += res.inputTokens;
      outputTokens += res.outputTokens;
      answeredModel = res.model;
      return { ...parseExtraction(res.text), model: res.model };
    };

    /** One call plus, when the answer is invalid, one repair call that re-sends the document. */
    const attempt = async (model: string, repair: boolean): Promise<Answer> => {
      const first = await call(model, USER_PROMPT);
      if (first.ok || !repair || deadline - now() < MIN_CALL_MS) return first;
      return call(model, `${USER_PROMPT}

${REPAIR_PREFIX}${first.issues}`);
    };

    let lastError = "INVALID_JSON";
    const models = [config.model, ...(config.fallbackModel && config.fallbackModel !== config.model ? [config.fallbackModel] : [])];
    for (const [i, model] of models.entries()) {
      try {
        const parsed = await attempt(model, i === 0);
        if (parsed.ok) return { ok: true, extraction: parsed.data, model: parsed.model, inputTokens, outputTokens };
        lastError = "INVALID_JSON";
      } catch (e) {
        if (!(e instanceof ModelError)) throw e;
        if (e.kind === "AUTH") return failure("AUTH");
        lastError = e.kind;
      }
    }
    return failure(lastError);
  } catch (e) {
    console.error("AI invoice extraction failed", e);
    return failure("UNKNOWN");
  }
}

export function reviewIssues(extraction: InvoiceExtraction, companyCurrency: string): { blocking: string[]; warnings: string[] } {
  const blocking: string[] = [];
  const { rate, amount } = extraction.withholding;
  // Retentions are often printed as negative figures, so any non-zero value blocks.
  if ((amount ?? 0) !== 0 || (rate ?? 0) !== 0) blocking.push("Las facturas con retención de IRPF todavía no se pueden importar.");
  if (extraction.currency !== null && extraction.currency !== companyCurrency) {
    blocking.push(`Solo se pueden importar facturas en ${companyCurrency}.`);
  }
  return { blocking, warnings: [] };
}

const TOLERANCE = new Decimal("0.01");

export function totalsMismatch(
  lines: LineInput[],
  printed: InvoiceExtraction["printedTotals"],
): null | { field: "subtotal" | "taxTotal" | "total"; computed: string; printed: string }[] {
  const computed = computeTotals(lines);
  const diffs = (["subtotal", "taxTotal", "total"] as const).flatMap((field) => {
    const value = printed[field];
    if (value === null) return [];
    const printedValue = new Decimal(value);
    return printedValue.minus(computed[field]).abs().greaterThan(TOLERANCE)
      ? [{ field, computed: computed[field], printed: printedValue.toFixed(2) }]
      : [];
  });
  return diffs.length > 0 ? diffs : null;
}
