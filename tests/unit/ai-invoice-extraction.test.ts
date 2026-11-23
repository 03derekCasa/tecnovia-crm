import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});

import { readFileSync } from "node:fs";

import type { AiConfig } from "@/lib/ai/config";
import { extractInvoice, invoiceExtractionSchema, reviewIssues, EMPTY_EXTRACTION } from "@/lib/ai/invoice-extraction";
import { totalsMismatch } from "@/lib/sales/invoice-import";
import { MIN_CALL_MS, REPAIR_PREFIX } from "@/lib/ai/daily-sales-agent";
import { ModelError } from "@/lib/ai/services/llm";

const config: AiConfig = { provider: "google", apiKey: "k", model: "primary", fallbackModel: "backup", timeoutMs: 30_000 };

const full = {
  number: "F-2026-001",
  issueDate: "2026-11-01",
  dueDate: "2026-12-01",
  currency: "eur",
  customer: { name: "Acme SL", taxId: "B123", address: "Calle 1", email: "a@acme.test", phone: "600" },
  lines: [{ description: "Widget", quantity: 2, unitPrice: 10, discountPercent: 0, taxRate: 21 }],
  printedTotals: { subtotal: 20, taxTotal: 4.2, total: 24.2 },
  withholding: { rate: null, amount: null },
  notes: "Thanks",
};

const ok = (body: unknown, model = "primary") => ({ text: JSON.stringify(body), model, inputTokens: 10, outputTokens: 5 });
const run = (callModel: ReturnType<typeof vi.fn>) =>
  extractInvoice({ config, callModel: callModel as never, document: new Uint8Array([1]), fileName: "f.pdf" });

describe("invoiceExtractionSchema", () => {
  it("parses a full extraction", () => {
    const parsed = invoiceExtractionSchema.parse(full);
    expect(parsed).toEqual({ ...full, currency: "EUR" });
  });

  it("ignores unknown keys", () => {
    const parsed = invoiceExtractionSchema.parse({ ...full, evil: "x", customer: { ...full.customer, extra: 1 } });
    expect(parsed).not.toHaveProperty("evil");
    expect(parsed.customer).not.toHaveProperty("extra");
  });

  it("invalid dates become null", () => {
    const parsed = invoiceExtractionSchema.parse({ ...full, issueDate: "01/11/2026", dueDate: "2026-02-31" });
    expect(parsed.issueDate).toBeNull();
    expect(parsed.dueDate).toBeNull();
  });

  it("turns blank strings into null and trims the rest", () => {
    const parsed = invoiceExtractionSchema.parse({ ...full, number: "  ", notes: "", customer: { ...full.customer, name: "  Acme  " } });
    expect(parsed.number).toBeNull();
    expect(parsed.notes).toBeNull();
    expect(parsed.customer.name).toBe("Acme");
  });

  it("caps the number of lines", () => {
    const line = full.lines[0];
    expect(invoiceExtractionSchema.safeParse({ ...full, lines: Array(200).fill(line) }).success).toBe(true);
    expect(invoiceExtractionSchema.safeParse({ ...full, lines: Array(201).fill(line) }).success).toBe(false);
  });

  it("defaults every missing field", () => {
    expect(EMPTY_EXTRACTION.lines).toEqual([]);
    expect(EMPTY_EXTRACTION.customer.name).toBeNull();
    expect(EMPTY_EXTRACTION.currency).toBeNull();
  });
});

describe("extractInvoice", () => {
  it("repairs once then succeeds", async () => {
    const callModel = vi.fn().mockResolvedValueOnce({ text: "not json", model: "primary", inputTokens: 10, outputTokens: 5 }).mockResolvedValueOnce(ok(full));
    const res = await run(callModel);
    expect(res).toMatchObject({ ok: true, model: "primary", inputTokens: 20, outputTokens: 10 });
    expect(callModel).toHaveBeenCalledTimes(2);
    const repair = callModel.mock.calls[1]![0];
    expect(repair.prompt).toContain(callModel.mock.calls[0]![0].prompt);
    expect(repair.prompt).toContain(REPAIR_PREFIX);
    expect(repair.prompt).toContain("no es un JSON válido");
    expect(repair.document.fileName).toBe("f.pdf");
  });

  it("uses the fallback model when the primary is unavailable", async () => {
    const callModel = vi.fn().mockRejectedValueOnce(new ModelError("UNAVAILABLE", "down")).mockResolvedValueOnce(ok(full, "backup"));
    const res = await run(callModel);
    expect(res).toMatchObject({ ok: true, model: "backup" });
    expect(callModel.mock.calls[1]![0].model).toBe("backup");
  });

  it("honours a deadline set by the caller", async () => {
    const callModel = vi.fn();
    const res = await extractInvoice({ config, callModel: callModel as never, document: new Uint8Array([1]), fileName: "f.pdf", now: () => 1000, deadline: 1000 + MIN_CALL_MS - 1 });
    expect(res).toMatchObject({ ok: false, error: "TIMEOUT" });
    expect(callModel).not.toHaveBeenCalled();
  });

  it("stops on AUTH", async () => {
    const callModel = vi.fn().mockRejectedValue(new ModelError("AUTH", "bad key"));
    const res = await run(callModel);
    expect(res).toMatchObject({ ok: false, error: "AUTH" });
    expect(callModel).toHaveBeenCalledTimes(1);
  });

  it("returns ok false when the prompt cannot be loaded", async () => {
    vi.mocked(readFileSync).mockImplementationOnce(() => {
      throw new Error("ENOENT");
    });
    const callModel = vi.fn();
    const res = await run(callModel);
    expect(res).toMatchObject({ ok: false, model: null, inputTokens: 0, outputTokens: 0 });
    expect(callModel).not.toHaveBeenCalled();
  });

  it("returns ok false after every attempt fails", async () => {
    const callModel = vi.fn().mockResolvedValue({ text: "nope", model: "primary", inputTokens: 1, outputTokens: 1 });
    const res = await run(callModel);
    expect(res).toMatchObject({ ok: false, inputTokens: 3, outputTokens: 3 });
    expect(res.ok === false && typeof res.error).toBe("string");
    expect(callModel).toHaveBeenCalledTimes(3);
  });
});

describe("reviewIssues", () => {
  it("blocks withholding", () => {
    const { blocking } = reviewIssues({ ...EMPTY_EXTRACTION, withholding: { rate: 15, amount: null } }, "EUR");
    expect(blocking).toEqual(["Las facturas con retención de IRPF todavía no se pueden importar."]);
    expect(reviewIssues({ ...EMPTY_EXTRACTION, withholding: { rate: null, amount: 3 } }, "EUR").blocking).toHaveLength(1);
    expect(reviewIssues({ ...EMPTY_EXTRACTION, withholding: { rate: null, amount: -15 } }, "EUR").blocking).toHaveLength(1);
    expect(reviewIssues({ ...EMPTY_EXTRACTION, withholding: { rate: -15, amount: null } }, "EUR").blocking).toHaveLength(1);
    expect(reviewIssues({ ...EMPTY_EXTRACTION, withholding: { rate: 0, amount: 0 } }, "EUR").blocking).toEqual([]);
  });

  it("blocks a foreign currency and accepts null", () => {
    expect(reviewIssues({ ...EMPTY_EXTRACTION, currency: "USD" }, "EUR").blocking).toEqual(["Solo se pueden importar facturas en EUR."]);
    expect(reviewIssues({ ...EMPTY_EXTRACTION, currency: "EUR" }, "EUR").blocking).toEqual([]);
    expect(reviewIssues({ ...EMPTY_EXTRACTION, currency: null }, "EUR").blocking).toEqual([]);
  });
});

describe("totalsMismatch", () => {
  const lines = [{ quantity: 2, unitPrice: 10, discountPercent: 0, taxRate: 21 }];
  it("reports only differences above 0.01", () => {
    expect(totalsMismatch(lines, { subtotal: 20.01, taxTotal: 4.2, total: null })).toBeNull();
    expect(totalsMismatch(lines, { subtotal: 20, taxTotal: 5, total: 24.2 })).toEqual([{ field: "taxTotal", computed: "4.20", printed: "5.00" }]);
  });
});
