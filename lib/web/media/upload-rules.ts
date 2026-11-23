// Upload limits shared by the editor (a quick check before uploading) and the server, which decides from the bytes.

/** Browser MIME types offered by the file input; the server still reads the real type from the bytes. */
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const MAX_BYTES = 10 * 1024 * 1024;

export const FORMAT_MESSAGE = "Formato no admitido. Sube una imagen JPG, PNG o WebP.";
export const SIZE_MESSAGE = "La imagen supera los 10 MB.";

/** Spanish reason a file cannot be uploaded, or null when it may be sent. */
export function validateImageFile(file: { type: string; size: number }): string | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) return FORMAT_MESSAGE;
  if (file.size > MAX_BYTES) return SIZE_MESSAGE;
  return null;
}
