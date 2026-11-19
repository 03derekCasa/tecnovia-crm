import { z } from "zod";
import { VARIANT_KEY_RE, type Crop } from "./media/variants";

// Landing document stored in web_pages.draft_document and in revisions.
// No HTML anywhere: every string is rendered as React text.

// Length limits of texts and lists, shared with the editor's field descriptors.
export const DOCUMENT_LIMITS = {
  title: 120,
  eyebrow: 40,
  body: 600,
  item: 300,
  label: 40,
  href: 500,
  items: 12,
  headerLinks: 5,
  steps: 6,
  stats: 6,
  plans: 3,
  planFeatures: 8,
} as const;

// Placeholder illustrations bundled in public/web-demo/<key>.svg.
export const DEMO_MEDIA_KEYS = [
  "services-hero",
  "services-card-1",
  "services-card-2",
  "services-card-3",
  "product-hero",
  "product-tile-1",
  "product-tile-2",
  "product-tile-3",
  "product-tile-4",
  "product-tile-5",
  "product-tile-6",
  "campaign-hero",
  "campaign-hero-mobile",
  "campaign-tile-1",
  "campaign-tile-2",
  "campaign-tile-3",
  "campaign-tile-4",
  "campaign-tile-5",
  "campaign-tile-6",
] as const;

export type DemoMediaKey = (typeof DEMO_MEDIA_KEYS)[number];

const ANCHOR_RE = /^#[a-z0-9]+(-[a-z0-9]+)*$/;
const MAILTO_RE = /^mailto:[^\s@<>"]+@[^\s@<>"?]+(\?[^\s<>"]*)?$/i;
const TEL_RE = /^tel:\+?[0-9][0-9 ().-]{2,29}$/i;
// Control characters and whitespace can hide a scheme from naive checks.
const UNSAFE_CHARS_RE = /[\u0000-\u001f\u007f\s]/;

function hrefKind(href: string): "anchor" | "external" | null {
  if (ANCHOR_RE.test(href)) return "anchor";
  if (TEL_RE.test(href)) return "external";
  if (UNSAFE_CHARS_RE.test(href)) return null;
  if (MAILTO_RE.test(href)) return "external";
  if (!/^https?:\/\//i.test(href)) return null;
  try {
    const url = new URL(href);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname ? "external" : null;
  } catch {
    return null;
  }
}

// Allow-list: http(s), mailto, tel and in-page anchors that exist.
export function isSafeHref(href: string, anchors: string[]): boolean {
  const kind = hrefKind(href);
  if (kind === "anchor") return anchors.includes(href.slice(1));
  return kind === "external";
}

const text = (max: number) => z.string().trim().max(max);
const list = <T extends z.ZodType>(item: T, max: number = DOCUMENT_LIMITS.items) => z.array(item).max(max);

// Widths rendered for a variant (at most 5 today: 1x1 adds the favicon squares), ascending and unique.
const variantWidthsSchema = z
  .array(z.number().int().positive())
  .min(1)
  .max(6)
  .refine((widths) => widths.every((w, i) => i === 0 || w > widths[i - 1]!), "Anchos de imagen no válidos");

// Images are referenced by id, never by URL or Base64: an upload names the web_media row, the variant (slot
// ratio + crop) rendered for it and the widths that exist, so renderers never point at a missing file.
export const mediaRefSchema = z.discriminatedUnion("source", [
  z.object({ source: z.literal("demo"), key: z.enum(DEMO_MEDIA_KEYS) }),
  z.object({
    source: z.literal("upload"),
    id: z.uuid(),
    variant: z.string().regex(VARIANT_KEY_RE),
    widths: variantWidthsSchema,
  }),
]);

// Float rounding allowance for crops that touch the right or bottom edge.
const CROP_EPSILON = 1e-6;

// Crop rectangle as fractions of the source image; it never leaves the image. z.number() rejects NaN and Infinity.
export const cropSchema: z.ZodType<Crop> = z
  .object({
    x: z.number().min(0).lt(1),
    y: z.number().min(0).lt(1),
    width: z.number().gt(0).max(1),
    height: z.number().gt(0).max(1),
  })
  .refine(
    (crop) => crop.x + crop.width <= 1 + CROP_EPSILON && crop.y + crop.height <= 1 + CROP_EPSILON,
    "El encuadre se sale de la imagen",
  );

export const imageFieldSchema = z.object({
  media: mediaRefSchema.nullable(),
  alt: text(DOCUMENT_LIMITS.item),
  crop: cropSchema.nullable().optional(),
  mobileMedia: mediaRefSchema.nullable().optional(),
  mobileCrop: cropSchema.nullable().optional(),
});

// Social image and favicon of the page, always parsed to { media, crop }. Documents stored before uploads (phases
// 1-3) hold the bare reference or null: it is wrapped as the same image without a crop.
const isLegacyMetaImage = (value: unknown) =>
  value === null || (typeof value === "object" && "source" in value);
const metaImageSchema = z.preprocess(
  (value) => (isLegacyMetaImage(value) ? { media: value, crop: null } : value),
  z.object({ media: mediaRefSchema.nullable(), crop: cropSchema.nullable().default(null) }),
);

export const linkFieldSchema = z.object({
  label: text(DOCUMENT_LIMITS.label).min(1, "El texto del enlace es obligatorio"),
  href: text(DOCUMENT_LIMITS.href).refine((href) => hrefKind(href) !== null, "Enlace no permitido"),
});

const base = { id: z.uuid(), hidden: z.boolean() };

const headerSchema = z.object({
  ...base,
  type: z.literal("header"),
  brand: text(DOCUMENT_LIMITS.title),
  links: list(linkFieldSchema, DOCUMENT_LIMITS.headerLinks),
  cta: linkFieldSchema.nullable(),
});

const heroSchema = z.object({
  ...base,
  type: z.literal("hero"),
  eyebrow: text(DOCUMENT_LIMITS.eyebrow),
  title: text(DOCUMENT_LIMITS.title),
  text: text(DOCUMENT_LIMITS.body),
  primaryCta: linkFieldSchema.nullable(),
  secondaryCta: linkFieldSchema.nullable(),
  image: imageFieldSchema,
});

const valueSchema = z.object({
  ...base,
  type: z.literal("value"),
  title: text(DOCUMENT_LIMITS.title),
  text: text(DOCUMENT_LIMITS.body),
  cta: linkFieldSchema.nullable(),
});

const cardsSchema = z.object({
  ...base,
  type: z.literal("cards"),
  title: text(DOCUMENT_LIMITS.title),
  intro: text(DOCUMENT_LIMITS.body),
  items: list(
    z.object({
      title: text(DOCUMENT_LIMITS.title),
      text: text(DOCUMENT_LIMITS.item),
      image: imageFieldSchema.optional(),
      link: linkFieldSchema.optional(),
    }),
  ),
});

const stepsSchema = z.object({
  ...base,
  type: z.literal("steps"),
  title: text(DOCUMENT_LIMITS.title),
  items: list(
    z.object({ title: text(DOCUMENT_LIMITS.title), text: text(DOCUMENT_LIMITS.item) }),
    DOCUMENT_LIMITS.steps,
  ),
});

const statsSchema = z.object({
  ...base,
  type: z.literal("stats"),
  title: text(DOCUMENT_LIMITS.title),
  items: list(
    z.object({ value: text(DOCUMENT_LIMITS.label), label: text(DOCUMENT_LIMITS.label) }),
    DOCUMENT_LIMITS.stats,
  ),
});

const gallerySchema = z.object({
  ...base,
  type: z.literal("gallery"),
  title: text(DOCUMENT_LIMITS.title),
  items: list(imageFieldSchema),
});

const testimonialsSchema = z.object({
  ...base,
  type: z.literal("testimonials"),
  title: text(DOCUMENT_LIMITS.title),
  items: list(
    z.object({
      quote: text(DOCUMENT_LIMITS.item),
      author: text(DOCUMENT_LIMITS.title),
      role: text(DOCUMENT_LIMITS.title),
      image: imageFieldSchema.optional(),
    }),
  ),
});

const plansSchema = z.object({
  ...base,
  type: z.literal("plans"),
  title: text(DOCUMENT_LIMITS.title),
  items: list(
    z.object({
      name: text(DOCUMENT_LIMITS.title),
      price: text(DOCUMENT_LIMITS.label),
      features: list(text(DOCUMENT_LIMITS.title), DOCUMENT_LIMITS.planFeatures),
      cta: linkFieldSchema.nullable(),
      featured: z.boolean(),
    }),
    DOCUMENT_LIMITS.plans,
  ),
});

const scheduleSchema = z.object({
  ...base,
  type: z.literal("schedule"),
  title: text(DOCUMENT_LIMITS.title),
  items: list(
    z.object({
      time: text(DOCUMENT_LIMITS.label),
      title: text(DOCUMENT_LIMITS.title),
      text: text(DOCUMENT_LIMITS.item),
    }),
  ),
});

const faqSchema = z.object({
  ...base,
  type: z.literal("faq"),
  title: text(DOCUMENT_LIMITS.title),
  items: list(z.object({ question: text(DOCUMENT_LIMITS.item), answer: text(DOCUMENT_LIMITS.body) })),
});

const ctaSchema = z.object({
  ...base,
  type: z.literal("cta"),
  title: text(DOCUMENT_LIMITS.title),
  text: text(DOCUMENT_LIMITS.body),
  cta: linkFieldSchema,
});

const formSchema = z.object({
  ...base,
  type: z.literal("form"),
  title: text(DOCUMENT_LIMITS.title),
  text: text(DOCUMENT_LIMITS.body),
  submitLabel: text(DOCUMENT_LIMITS.label).min(1, "El texto del botón es obligatorio"),
});

const footerSchema = z.object({
  ...base,
  type: z.literal("footer"),
  text: text(DOCUMENT_LIMITS.body),
  links: list(linkFieldSchema),
  legal: text(DOCUMENT_LIMITS.item),
});

export const sectionSchema = z.discriminatedUnion("type", [
  headerSchema,
  heroSchema,
  valueSchema,
  cardsSchema,
  stepsSchema,
  statsSchema,
  gallerySchema,
  testimonialsSchema,
  plansSchema,
  scheduleSchema,
  faqSchema,
  ctaSchema,
  formSchema,
  footerSchema,
]);

export const webPageMetaSchema = z.object({
  seoTitle: text(70),
  seoDescription: text(160),
  ogImage: metaImageSchema,
  favicon: metaImageSchema,
  privacyUrl: text(300).refine(
    (url) => url === "" || (/^https:/i.test(url) && hrefKind(url) === "external"),
    "La URL debe empezar por https://",
  ),
});

export const MAX_SECTIONS = 40;

export const webDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  meta: webPageMetaSchema,
  sections: z
    .array(sectionSchema)
    .max(MAX_SECTIONS)
    .refine(
      (sections) => new Set(sections.map((s) => s.id)).size === sections.length,
      "Hay secciones con el mismo identificador.",
    ),
});

export type MediaRef = z.infer<typeof mediaRefSchema>;
export type ImageField = z.infer<typeof imageFieldSchema>;
export type LinkField = z.infer<typeof linkFieldSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type SectionType = Section["type"];
export type WebDocument = z.infer<typeof webDocumentSchema>;

// Anchor id per visible section: the section type, or `type-n` for later duplicates.
export function sectionAnchors(sections: Section[]): Record<string, string> {
  const seen = new Map<SectionType, number>();
  const anchors: Record<string, string> = {};
  for (const section of sections) {
    if (section.hidden) continue;
    const n = (seen.get(section.type) ?? 0) + 1;
    seen.set(section.type, n);
    anchors[section.id] = n === 1 ? section.type : `${section.type}-${n}`;
  }
  return anchors;
}

// The single place that knows which fields of each section type are links. Returns the section with every link
// passed through `fn`; null drops an optional link, while a mandatory one keeps its label and points to the hero,
// which every document has.
export function mapSectionLinks(section: Section, fn: (link: LinkField) => LinkField | null): Section {
  const optional = (link: LinkField | null | undefined) => (link ? fn(link) : null);
  const all = (links: LinkField[]) => links.flatMap((link) => fn(link) ?? []);
  switch (section.type) {
    case "header":
      return { ...section, links: all(section.links), cta: optional(section.cta) };
    case "hero":
      return { ...section, primaryCta: optional(section.primaryCta), secondaryCta: optional(section.secondaryCta) };
    case "value":
      return { ...section, cta: optional(section.cta) };
    case "cards":
      return {
        ...section,
        items: section.items.map(({ link, ...item }) => {
          const mapped = optional(link);
          return mapped ? { ...item, link: mapped } : item;
        }),
      };
    case "plans":
      return { ...section, items: section.items.map((item) => ({ ...item, cta: optional(item.cta) })) };
    case "cta":
      return { ...section, cta: fn(section.cta) ?? { ...section.cta, href: "#hero" } };
    case "footer":
      return { ...section, links: all(section.links) };
    default:
      return section;
  }
}

// Every link in a section, for anchor and scheme checks.
export function sectionLinks(section: Section): LinkField[] {
  const links: LinkField[] = [];
  mapSectionLinks(section, (link) => {
    links.push(link);
    return link;
  });
  return links;
}
