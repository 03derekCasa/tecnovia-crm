import {
  webDocumentSchema,
  type ImageField,
  type Section,
} from "./document";
import { slugSchema } from "./slug";
import { checkSections, type TemplateKey } from "./templates";

export { webPageMetaSchema } from "./document";

export type PublishIssue = { level: "error" | "warning"; message: string; sectionId?: string };

function sectionImages(section: Section): ImageField[] {
  switch (section.type) {
    case "hero":
      return [section.image];
    case "cards":
      return section.items.flatMap((item) => (item.image ? [item.image] : []));
    case "gallery":
      return section.items;
    case "testimonials":
      return section.items.flatMap((item) => (item.image ? [item.image] : []));
    default:
      return [];
  }
}

// Blocking errors and non-blocking warnings for publishing a draft. Pure: no I/O.
export function checkForPublish(input: { document: unknown; template: TemplateKey; slug: string }): PublishIssue[] {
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

  for (const section of doc.sections) {
    if (!section.hidden && sectionImages(section).some((image) => image.media && image.alt === "")) {
      issues.push({
        level: "warning",
        message: "Hay imágenes sin texto alternativo en esta sección.",
        sectionId: section.id,
      });
    }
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
