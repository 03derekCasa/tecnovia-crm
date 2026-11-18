import {
  isSafeHref,
  sectionAnchors,
  sectionLinks,
  type SectionType,
  type WebDocument,
} from "./document";

export type TemplateKey = "services" | "product" | "campaign";

export type SectionRule = {
  type: SectionType;
  label: string;
  required: boolean;
  single: boolean;
  movable: boolean;
  duplicable: boolean;
};

export type TemplateDef = {
  key: TemplateKey;
  label: string;
  description: string;
  reference: string;
  sections: SectionRule[];
};

// Default section names; a template may rename a section in its rules.
export const SECTION_LABELS: Record<SectionType, string> = {
  header: "Cabecera",
  hero: "Portada",
  value: "Propuesta de valor",
  cards: "Tarjetas",
  steps: "Pasos",
  stats: "Cifras",
  gallery: "Galería",
  testimonials: "Testimonios",
  plans: "Planes",
  schedule: "Programa",
  faq: "Preguntas frecuentes",
  cta: "Llamada a la acción",
  form: "Formulario",
  footer: "Pie de página",
};

export const FIXED_SECTIONS: SectionType[] = ["header", "hero", "footer"];
const SINGLE: SectionType[] = [...FIXED_SECTIONS, "form"];
// List-like sections that can be duplicated (spec section 5).
export const DUPLICABLE_SECTIONS: SectionType[] = ["cards", "gallery", "testimonials", "faq"];

function rule(type: SectionType, label = SECTION_LABELS[type], required = FIXED_SECTIONS.includes(type)): SectionRule {
  return {
    type,
    label,
    required,
    single: SINGLE.includes(type),
    movable: !FIXED_SECTIONS.includes(type),
    duplicable: DUPLICABLE_SECTIONS.includes(type),
  };
}

export const TEMPLATES: Record<TemplateKey, TemplateDef> = {
  services: {
    key: "services",
    label: "Servicios profesionales",
    description: "Para empresas de servicios: propuesta clara, proceso, confianza y formulario de contacto.",
    reference: "docs/web-pages/references/services-reference.md",
    sections: [
      rule("header"),
      rule("hero"),
      rule("cards", "Servicios"),
      rule("steps", "Proceso"),
      rule("stats", "Cifras de confianza"),
      rule("testimonials"),
      rule("faq"),
      rule("form", "Formulario de contacto"),
      rule("footer"),
    ],
  },
  product: {
    key: "product",
    label: "Producto premium",
    description: "Para presentar un producto: imagen protagonista, características, galería y planes.",
    reference: "docs/web-pages/references/product-reference.md",
    sections: [
      rule("header"),
      rule("hero"),
      rule("value"),
      rule("cards", "Características"),
      rule("gallery"),
      rule("steps", "Tres pasos"),
      rule("plans", "Planes", false),
      rule("faq"),
      rule("cta", "Llamada final"),
      rule("footer"),
    ],
  },
  campaign: {
    key: "campaign",
    label: "Campaña dinámica",
    description: "Para campañas y eventos: foto a sangre, mensaje directo, programa e inscripción.",
    reference: "docs/web-pages/references/campaign-reference.md",
    sections: [
      rule("header"),
      rule("hero"),
      rule("value", "Mensaje principal"),
      rule("cards", "Destacados"),
      rule("gallery", "Galería editorial"),
      rule("schedule"),
      rule("testimonials"),
      rule("form", "Inscripción"),
      rule("faq"),
      rule("footer"),
    ],
  },
};

export const TEMPLATE_KEYS = Object.keys(TEMPLATES) as TemplateKey[];

/** Name of a section type in a template ("Servicios" for cards in services), else the default name. */
export function sectionLabel(template: TemplateKey, type: SectionType): string {
  return TEMPLATES[template].sections.find((r) => r.type === type)?.label ?? SECTION_LABELS[type];
}

// Structural issues of a schema-valid document for a template. Empty = valid.
export function checkSections(template: TemplateKey, doc: WebDocument): string[] {
  const def = TEMPLATES[template];
  const rules = new Map(def.sections.map((r) => [r.type, r]));
  const issues: string[] = [];
  const sections = doc.sections;

  for (const type of new Set(sections.map((s) => s.type))) {
    if (!rules.has(type)) {
      issues.push(`La plantilla "${def.label}" no admite la sección "${sectionLabel(template, type)}".`);
    }
  }

  for (const r of def.sections) {
    const matches = sections.filter((s) => s.type === r.type);
    const label = sectionLabel(template, r.type);
    if (r.required && matches.length === 0) issues.push(`Falta la sección obligatoria "${label}".`);
    // Single sections are never duplicable, so this also covers `single`.
    if (!r.duplicable && matches.length > 1) issues.push(`Solo puede haber una sección "${label}".`);
    if (r.required && matches.some((s) => s.hidden)) issues.push(`La sección "${label}" no se puede ocultar.`);
  }

  const expectedAt: [number, SectionType][] = [
    [0, "header"],
    [1, "hero"],
    [sections.length - 1, "footer"],
  ];
  for (const [index, type] of expectedAt) {
    const present = sections.some((s) => s.type === type);
    if (present && sections[index]?.type !== type) {
      issues.push(`La sección "${sectionLabel(template, type)}" está fuera de su posición fija.`);
    }
  }

  const anchors = Object.values(sectionAnchors(sections));
  for (const section of sections) {
    if (section.hidden) continue;
    for (const link of sectionLinks(section)) {
      if (!isSafeHref(link.href, anchors)) {
        issues.push(`El enlace "${link.href}" de la sección "${sectionLabel(template, section.type)}" no es válido o apunta a una sección que no existe.`);
      }
    }
  }

  return issues;
}
