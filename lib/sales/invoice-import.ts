import Decimal from "decimal.js";
import type { InvoiceExtraction } from "@/lib/ai/invoice-extraction";
import { computeTotals, type LineInput } from "@/lib/sales/money";

/** Invoice PDF import constraints shared by the drop zone (client) and the import actions (server). */
export const MAX_IMPORT_PDF_BYTES = 10 * 1024 * 1024;
export const IMPORT_PDF_TYPE_MESSAGE = "El archivo debe ser un PDF.";
export const IMPORT_PDF_SIZE_MESSAGE = "El PDF no puede superar 10 MB.";
/** Shown when the model could not read the PDF; the review form still opens empty. */
export const EXTRACTION_FAILED_MESSAGE = "No se pudo leer la factura. Prueba de nuevo o introduce los datos a mano.";

/** Returns a Spanish error message, or null when the file is acceptable. */
export function validateImportPdf(file: { type: string; size: number }): string | null {
  if (file.type !== "application/pdf") return IMPORT_PDF_TYPE_MESSAGE;
  if (file.size > MAX_IMPORT_PDF_BYTES) return IMPORT_PDF_SIZE_MESSAGE;
  return null;
}

/** Upper-cased, without spaces, dots or dashes: "b-12.345 678" and "B12345678" are the same tax id. */
export const normaliseTaxId = (value: string | null) => (value ?? "").replace(/[\s.-]/g, "").toUpperCase();

const TOLERANCE = new Decimal("0.01");

/** Printed totals that differ from the computed ones by more than 0.01; null when they all agree (or are missing). */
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
