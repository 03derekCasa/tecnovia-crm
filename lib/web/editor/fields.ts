import type { z } from "zod";
import { DOCUMENT_LIMITS as LIMITS, type SectionType } from "../document";
import { SECTION_LABELS, TEMPLATES, type TemplateKey } from "../templates";

// What the properties panel shows for each section type. Limits come from the document schema.

export type FieldDescriptor = {
  /** Property of the section (or of the list item). "" edits the list item itself (lists of links, images, texts). */
  key: string;
  label: string;
  kind: "text" | "textarea" | "link" | "image" | "items" | "toggle";
  /** Maximum length of a text, or of each text of a list of texts. */
  max?: number;
  /** The field can be left out (null or absent). */
  optional?: boolean;
  /** Name of one element of an `items` list ("Tarjeta", "Pregunta"). */
  itemLabel?: string;
  itemFields?: FieldDescriptor[];
  maxItems?: number;
};

const text = (key: string, label: string, max: number): FieldDescriptor => ({ key, label, kind: "text", max });
const textarea = (key: string, label: string, max: number): FieldDescriptor => ({ key, label, kind: "textarea", max });
const link = (key: string, label: string, optional = true): FieldDescriptor => ({ key, label, kind: "link", optional });
const image = (key: string, label: string, optional = false): FieldDescriptor => ({
  key,
  label,
  kind: "image",
  optional,
});
const items = (
  key: string,
  label: string,
  itemLabel: string,
  maxItems: number,
  itemFields: FieldDescriptor[],
): FieldDescriptor => ({ key, label, kind: "items", itemLabel, maxItems, itemFields });

const title = text("title", "Título", LIMITS.title);
const body = textarea("text", "Texto", LIMITS.body);
const navLinks = (maxItems: number) =>
  items("links", "Enlaces", "Enlace", maxItems, [link("", "Enlace", false)]);

export const SECTION_FIELDS: Record<SectionType, FieldDescriptor[]> = {
  header: [text("brand", "Marca", LIMITS.title), navLinks(LIMITS.headerLinks), link("cta", "Botón")],
  hero: [
    text("eyebrow", "Antetítulo", LIMITS.eyebrow),
    title,
    body,
    link("primaryCta", "Botón principal"),
    link("secondaryCta", "Botón secundario"),
    image("image", "Imagen"),
  ],
  value: [title, body, link("cta", "Botón")],
  cards: [
    title,
    textarea("intro", "Introducción", LIMITS.body),
    items("items", "Tarjetas", "Tarjeta", LIMITS.items, [
      title,
      textarea("text", "Texto", LIMITS.item),
      image("image", "Imagen", true),
      link("link", "Enlace"),
    ]),
  ],
  steps: [
    title,
    items("items", "Pasos", "Paso", LIMITS.steps, [title, textarea("text", "Texto", LIMITS.item)]),
  ],
  stats: [
    title,
    items("items", "Cifras", "Cifra", LIMITS.stats, [
      text("value", "Valor", LIMITS.label),
      text("label", "Etiqueta", LIMITS.label),
    ]),
  ],
  gallery: [title, items("items", "Imágenes", "Imagen", LIMITS.items, [image("", "Imagen")])],
  testimonials: [
    title,
    items("items", "Testimonios", "Testimonio", LIMITS.items, [
      textarea("quote", "Cita", LIMITS.item),
      text("author", "Autor", LIMITS.title),
      text("role", "Cargo", LIMITS.title),
      image("image", "Foto", true),
    ]),
  ],
  plans: [
    title,
    items("items", "Planes", "Plan", LIMITS.plans, [
      text("name", "Nombre", LIMITS.title),
      text("price", "Precio", LIMITS.label),
      items("features", "Características", "Característica", LIMITS.planFeatures, [
        text("", "Característica", LIMITS.title),
      ]),
      link("cta", "Botón"),
      { key: "featured", label: "Destacado", kind: "toggle" },
    ]),
  ],
  schedule: [
    title,
    items("items", "Programa", "Actividad", LIMITS.items, [
      text("time", "Hora", LIMITS.label),
      title,
      textarea("text", "Texto", LIMITS.item),
    ]),
  ],
  faq: [
    title,
    items("items", "Preguntas", "Pregunta", LIMITS.items, [
      textarea("question", "Pregunta", LIMITS.item),
      textarea("answer", "Respuesta", LIMITS.body),
    ]),
  ],
  cta: [title, body, link("cta", "Botón", false)],
  form: [title, body, text("submitLabel", "Texto del botón", LIMITS.label)],
  footer: [body, navLinks(LIMITS.items), text("legal", "Texto legal", LIMITS.item)],
};

export const INVALID_DOCUMENT_MESSAGE = "El contenido de la landing no es válido.";

// Field name for a path inside a section: "Título", "Respuesta 2", "Plan 1 · Característica 3". Null if unknown.
function fieldLabel(fields: FieldDescriptor[], path: PropertyKey[]): string | null {
  const [key, index, ...rest] = path;
  const field = fields.find((f) => f.key === key);
  if (!field) return null;
  if (field.kind !== "items" || typeof index !== "number") return field.label;
  const n = index + 1;
  const inner = field.itemFields?.find((f) => f.key === rest[0]);
  if (inner?.kind === "items") {
    const nested = fieldLabel(field.itemFields ?? [], rest);
    return nested && `${field.itemLabel} ${n} · ${nested}`;
  }
  const label = (inner ?? field.itemFields?.find((f) => f.key === ""))?.label ?? field.itemLabel;
  return `${label} ${n}`;
}

function reason(issue: z.core.$ZodIssue): string {
  if (issue.code === "too_big" && issue.origin === "string") return `máximo ${issue.maximum} caracteres.`;
  if (issue.code === "too_big" && issue.origin === "array") return `máximo ${issue.maximum} elementos.`;
  if (issue.code === "too_small" && issue.origin === "string") {
    return issue.minimum === 1 ? "obligatorio." : `mínimo ${issue.minimum} caracteres.`;
  }
  // Refinements of the document schema carry Spanish messages.
  if (issue.code === "custom") return `${issue.message.replace(/\.$/, "")}.`;
  return "no es válido.";
}

/** Spanish message for a webDocumentSchema issue, with the template's section names: "Portada · Título: máximo 120
 * caracteres." */
export function documentIssueMessage(
  template: TemplateKey,
  document: unknown,
  issue: z.core.$ZodIssue | undefined,
): string {
  if (!issue) return INVALID_DOCUMENT_MESSAGE;
  const [root, index, ...path] = issue.path;
  if (root !== "sections" || typeof index !== "number") {
    return issue.code === "custom" ? issue.message : INVALID_DOCUMENT_MESSAGE;
  }
  const sections = (document as { sections?: unknown } | null)?.sections;
  const type = Array.isArray(sections) ? (sections[index] as { type?: unknown } | null)?.type : undefined;
  if (typeof type !== "string" || !Object.hasOwn(SECTION_FIELDS, type)) return INVALID_DOCUMENT_MESSAGE;
  const label = fieldLabel(SECTION_FIELDS[type as SectionType], path);
  if (!label) return INVALID_DOCUMENT_MESSAGE;
  const rule = TEMPLATES[template].sections.find((r) => r.type === type);
  return `${rule?.label ?? SECTION_LABELS[type as SectionType]} · ${label}: ${reason(issue)}`;
}
