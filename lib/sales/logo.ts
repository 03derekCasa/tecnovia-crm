/** Logo constraints shared by the settings form (client) and the upload service (server). */
export const LOGO_EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
/** Image formats @react-pdf/renderer can embed (it cannot decode WebP). */
export const PDF_LOGO_FORMATS: Record<string, "png" | "jpg"> = { "image/png": "png", "image/jpeg": "jpg" };
export const MAX_LOGO_BYTES = 1024 * 1024;
export const LOGO_TYPE_MESSAGE = "El logo debe ser una imagen PNG, JPG o WebP.";
export const LOGO_SIZE_MESSAGE = "El logo no puede superar 1 MB.";

/** Returns a Spanish error message, or null when the file is acceptable. */
export function validateLogoFile(file: { type: string; size: number }): string | null {
  if (!LOGO_EXTENSIONS[file.type]) return LOGO_TYPE_MESSAGE;
  if (file.size > MAX_LOGO_BYTES) return LOGO_SIZE_MESSAGE;
  return null;
}
