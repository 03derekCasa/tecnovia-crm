import { webDocumentSchema } from "./document";
import { imageSlots } from "./media/document-images";
import { variantRatio } from "./media/variants";
import { slugSchema } from "./slug";
import { checkSections, type TemplateKey } from "./templates";

export type PublishIssue = { level: "error" | "warning"; message: string; sectionId?: string };

// Blocking errors and non-blocking warnings for publishing a draft. Pure: no I/O. `mediaIds` are the ids of the
// page's own media (web_media rows of the page): an uploaded image outside them cannot be published.
export function checkForPublish(input: {
  document: unknown;
  template: TemplateKey;
  slug: string;
  mediaIds: readonly string[];
}): PublishIssue[] {
  const issues: PublishIssue[] = [];

  const slug = slugSchema.safeParse(input.slug);
  if (!slug.success) issues.push({ level: "error", message: slug.error.issues[0]?.message ?? "La dirección no es válida." });

  const parsed = webDocumentSchema.safeParse(input.document);
  if (!parsed.success) {
    issues.push({ level: "error", message: "El contenido de la página no es válido." });
    return issues;
  }
  const doc = parsed.data;

  for (const message of checkSections(input.template, doc)) issues.push({ level: "error", message });

  // The public page does not render hidden sections, so their images are not checked.
  const slots = imageSlots(doc, input.template).filter((slot) => !slot.hidden);
  const mediaIds = new Set(input.mediaIds);
  for (const slot of slots) {
    if (slot.media?.source !== "upload") continue;
    const sectionId = slot.sectionId ?? undefined;
    if (!mediaIds.has(slot.media.id)) {
      issues.push({
        level: "error",
        message: `La imagen de "${slot.label}" no está entre las imágenes de esta landing.`,
        sectionId,
      });
    } else if (variantRatio(slot.media.variant) !== slot.ratio) {
      issues.push({
        level: "error",
        message: `La imagen de "${slot.label}" no tiene el encuadre de esta plantilla.`,
        sectionId,
      });
    }
  }

  const withoutAlt = new Set(slots.flatMap((slot) => (slot.sectionId && slot.media && slot.alt === "" ? [slot.sectionId] : [])));
  for (const sectionId of withoutAlt) {
    issues.push({ level: "warning", message: "Hay imágenes sin texto alternativo en esta sección.", sectionId });
  }

  const form = doc.sections.find((s) => s.type === "form" && !s.hidden);
  if (form && doc.meta.privacyUrl === "") {
    issues.push({
      level: "error",
      message: "Añade la URL de la política de privacidad para publicar el formulario.",
      sectionId: form.id,
    });
  }

  if (doc.meta.seoTitle === "") issues.push({ level: "warning", message: "Añade un título SEO." });
  if (doc.meta.seoDescription === "") issues.push({ level: "warning", message: "Añade una descripción SEO." });

  return issues;
}
