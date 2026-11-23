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
