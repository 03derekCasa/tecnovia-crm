import { z } from "zod";

// Landing document stored in web_pages.draft_document and in revisions.
// No HTML anywhere: every string is rendered as React text.

const MAX = {
  title: 120,
  eyebrow: 40,
  body: 600,
  item: 300,
  label: 40,
  href: 500,
  items: 12,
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
const list = <T extends z.ZodType>(item: T, max: number = MAX.items) => z.array(item).max(max);

export const mediaRefSchema = z.discriminatedUnion("source", [
  z.object({ source: z.literal("demo"), key: z.enum(DEMO_MEDIA_KEYS) }),
  z.object({ source: z.literal("upload"), id: z.uuid() }),
]);

export const imageFieldSchema = z.object({
  media: mediaRefSchema.nullable(),
  alt: text(MAX.item),
  mobileMedia: mediaRefSchema.nullable().optional(),
});

export const linkFieldSchema = z.object({
  label: text(MAX.label).min(1, "El texto del enlace es obligatorio"),
  href: text(MAX.href).refine((href) => hrefKind(href) !== null, "Enlace no permitido"),
});

const base = { id: z.uuid(), hidden: z.boolean() };

const headerSchema = z.object({
  ...base,
  type: z.literal("header"),
  brand: text(MAX.title),
  links: list(linkFieldSchema, 5),
  cta: linkFieldSchema.nullable(),
});

const heroSchema = z.object({
  ...base,
  type: z.literal("hero"),
  eyebrow: text(MAX.eyebrow),
  title: text(MAX.title),
  text: text(MAX.body),
  primaryCta: linkFieldSchema.nullable(),
  secondaryCta: linkFieldSchema.nullable(),
  image: imageFieldSchema,
});

const valueSchema = z.object({
  ...base,
  type: z.literal("value"),
  title: text(MAX.title),
  text: text(MAX.body),
  cta: linkFieldSchema.nullable(),
});

const cardsSchema = z.object({
  ...base,
  type: z.literal("cards"),
  title: text(MAX.title),
  intro: text(MAX.body),
  items: list(
    z.object({
      title: text(MAX.title),
      text: text(MAX.item),
      image: imageFieldSchema.optional(),
      link: linkFieldSchema.optional(),
    }),
  ),
});

const stepsSchema = z.object({
  ...base,
  type: z.literal("steps"),
  title: text(MAX.title),
  items: list(z.object({ title: text(MAX.title), text: text(MAX.item) }), 6),
});

const statsSchema = z.object({
  ...base,
  type: z.literal("stats"),
  title: text(MAX.title),
  items: list(z.object({ value: text(MAX.label), label: text(MAX.label) }), 6),
});

const gallerySchema = z.object({
  ...base,
  type: z.literal("gallery"),
  title: text(MAX.title),
  items: list(imageFieldSchema),
});

const testimonialsSchema = z.object({
  ...base,
  type: z.literal("testimonials"),
  title: text(MAX.title),
  items: list(
    z.object({
      quote: text(MAX.item),
      author: text(MAX.title),
      role: text(MAX.title),
      image: imageFieldSchema.optional(),
    }),
  ),
});

const plansSchema = z.object({
  ...base,
  type: z.literal("plans"),
  title: text(MAX.title),
  items: list(
    z.object({
      name: text(MAX.title),
      price: text(MAX.label),
      features: list(text(MAX.title), 8),
      cta: linkFieldSchema.nullable(),
      featured: z.boolean(),
    }),
    3,
  ),
});

const scheduleSchema = z.object({
  ...base,
  type: z.literal("schedule"),
  title: text(MAX.title),
  items: list(z.object({ time: text(MAX.label), title: text(MAX.title), text: text(MAX.item) })),
});

const faqSchema = z.object({
  ...base,
  type: z.literal("faq"),
  title: text(MAX.title),
  items: list(z.object({ question: text(MAX.item), answer: text(MAX.body) })),
});

const ctaSchema = z.object({
  ...base,
  type: z.literal("cta"),
  title: text(MAX.title),
  text: text(MAX.body),
  cta: linkFieldSchema,
});

const formSchema = z.object({
  ...base,
  type: z.literal("form"),
  title: text(MAX.title),
  text: text(MAX.body),
  submitLabel: text(MAX.label).min(1, "El texto del botón es obligatorio"),
});

const footerSchema = z.object({
  ...base,
  type: z.literal("footer"),
  text: text(MAX.body),
  links: list(linkFieldSchema),
  legal: text(MAX.item),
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
  ogImage: mediaRefSchema.nullable(),
  favicon: mediaRefSchema.nullable(),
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

// Every link in a section, for anchor and scheme checks.
export function sectionLinks(section: Section): LinkField[] {
  switch (section.type) {
    case "header":
      return [...section.links, ...(section.cta ? [section.cta] : [])];
    case "hero":
      return [section.primaryCta, section.secondaryCta].filter((l): l is LinkField => l !== null);
    case "value":
      return section.cta ? [section.cta] : [];
    case "cards":
      return section.items.flatMap((item) => (item.link ? [item.link] : []));
    case "plans":
      return section.items.flatMap((item) => (item.cta ? [item.cta] : []));
    case "cta":
      return [section.cta];
    case "footer":
      return section.links;
    default:
      return [];
  }
}
