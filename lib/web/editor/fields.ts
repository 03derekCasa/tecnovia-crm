import { DOCUMENT_LIMITS as LIMITS, type SectionType } from "../document";

// What the properties panel shows for each section type. Limits come from the document schema.

export type FieldDescriptor = {
  /** Property of the section (or of the list item). "" edits the list item itself (lists of links, images, texts). */
  key: string;
  label: string;
  kind: "text" | "textarea" | "link" | "image" | "items";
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
