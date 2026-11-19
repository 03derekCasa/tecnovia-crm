import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { demoDocument } from "@/lib/web/demo-content";
import {
  imageFieldSchema,
  linkFieldSchema,
  sectionLinks,
  sectionSchema,
  webDocumentSchema,
  type Section,
  type WebDocument,
} from "@/lib/web/document";
import { documentIssueMessage, META_IMAGE_FIELDS, SECTION_FIELDS, type FieldDescriptor } from "@/lib/web/editor/fields";
import { TEMPLATE_KEYS, type TemplateKey } from "@/lib/web/templates";

type Path = (string | number)[];

// Identity and visibility are managed by the sections list, not the properties panel.
const NOT_DESCRIBED = new Set(["id", "type", "hidden"]);

const isValid = (section: unknown) => sectionSchema.safeParse(section).success;

function getAt(value: unknown, path: Path): unknown {
  return path.reduce<unknown>((current, key) => (current as Record<string | number, unknown>)[key], value);
}

function setAt(section: Section, path: Path, value: unknown): unknown {
  const copy = structuredClone(section) as unknown as Record<string | number, unknown>;
  const parent = getAt(copy, path.slice(0, -1)) as Record<string | number, unknown>;
  parent[path[path.length - 1]!] = value;
  return copy;
}

function schemaOf(type: Section["type"]): z.ZodObject {
  const option = sectionSchema.options.find((o) => o.shape.type.value === type);
  if (!option) throw new Error(`no schema for ${type}`);
  return option as unknown as z.ZodObject;
}

// Keys of the objects of a list; [""] when the elements are edited whole (links, images, texts).
function elementKeys(list: z.ZodType): string[] {
  const element = (list as z.ZodArray<z.ZodType>).element as z.ZodType & { shape?: object };
  if (!element.shape || element === linkFieldSchema || element === imageFieldSchema) return [""];
  return Object.keys(element.shape).filter((key) => !NOT_DESCRIBED.has(key));
}

function checkDescriptor(section: Section, field: FieldDescriptor, parent: Path) {
  const path = field.key === "" ? parent : [...parent, field.key];
  const where = `${section.type}.${path.join(".")}`;

  if (path.length === 1) expect(schemaOf(section.type).shape, where).toHaveProperty(field.key);
  const nullish = isValid(setAt(section, path, null)) || isValid(setAt(section, path, undefined));
  expect(nullish, `${where} optional`).toBe(field.optional === true);

  if (field.kind === "text" || field.kind === "textarea" || field.max !== undefined) {
    expect(field.max, `${where} max`).toBeDefined();
    expect(isValid(setAt(section, path, "x".repeat(field.max!))), `${where} at max`).toBe(true);
    expect(isValid(setAt(section, path, "x".repeat(field.max! + 1))), `${where} over max`).toBe(false);
  }
  if (field.kind === "link") {
    expect(isValid(setAt(section, path, { label: "Ir", href: "https://example.com" })), where).toBe(true);
    expect(isValid(setAt(section, path, { label: "Ir", href: "javascript:alert(1)" })), where).toBe(false);
  }
  if (field.kind === "image") {
    expect(isValid(setAt(section, path, { media: null, alt: "Foto" })), where).toBe(true);
    expect(isValid(setAt(section, path, { media: null, alt: 1 })), where).toBe(false);
  }
  if (field.kind === "toggle") {
    expect(isValid(setAt(section, path, true)) && isValid(setAt(section, path, false)), where).toBe(true);
    expect(isValid(setAt(section, path, "yes")), where).toBe(false);
  }
  if (field.kind === "items") {
    const list = getAt(section, path) as unknown[];
    expect(list.length, `${where} demo items`).toBeGreaterThan(0);
    expect(field.itemLabel, where).toBeTruthy();
    expect(field.maxItems, `${where} maxItems`).toBeDefined();
    expect(isValid(setAt(section, path, Array(field.maxItems).fill(list[0]))), `${where} at maxItems`).toBe(true);
    expect(isValid(setAt(section, path, Array(field.maxItems! + 1).fill(list[0]))), `${where} over maxItems`).toBe(
      false,
    );
    expect(field.itemFields?.length, where).toBeGreaterThan(0);
    for (const item of field.itemFields ?? []) checkDescriptor(section, item, [...path, 0]);
  }
}

describe("section field descriptors", () => {
  for (const template of TEMPLATE_KEYS) {
    for (const section of demoDocument(template, "Acme").sections) {
      it(`${template}: ${section.type} descriptors match the schema`, () => {
        const fields = SECTION_FIELDS[template][section.type];
        for (const field of fields) checkDescriptor(section, field, []);
      });
    }
  }

  it("describes every editable field of every section type", () => {
    for (const template of TEMPLATE_KEYS) {
      for (const [type, fields] of Object.entries(SECTION_FIELDS[template]) as [Section["type"], FieldDescriptor[]][]) {
        const shape = schemaOf(type).shape as Record<string, z.ZodType>;
        const keys = Object.keys(shape).filter((key) => !NOT_DESCRIBED.has(key));
        expect(fields.map((f) => f.key).sort(), type).toEqual(keys.sort());
        for (const field of fields) {
          if (field.kind !== "items") continue;
          const expected = elementKeys(shape[field.key]!).sort();
          expect(field.itemFields?.map((f) => f.key).sort(), `${type}.${field.key}`).toEqual(expected);
        }
      }
    }
  });
});

describe("image slot ratios", () => {
  type SlotRatio = { where: string; ratio?: string; mobileRatio?: string };
  // Every image descriptor below `fields`, as "type.key" (list items joined with their list key).
  function imageRatios(fields: FieldDescriptor[], prefix: string): SlotRatio[] {
    return fields.flatMap((field) => {
      const where = field.key === "" ? prefix : `${prefix}.${field.key}`;
      if (field.kind === "items") return imageRatios(field.itemFields ?? [], where);
      return field.kind === "image" ? [{ where, ratio: field.ratio, mobileRatio: field.mobileRatio }] : [];
    });
  }
  const ratios = (template: TemplateKey, type: Section["type"]) =>
    imageRatios(SECTION_FIELDS[template][type], type).map(({ where, ratio, mobileRatio }) =>
      mobileRatio ? `${where}=${ratio}/${mobileRatio}` : `${where}=${ratio}`,
    );

  it("gives every image the ratio its template renders", () => {
    expect(ratios("services", "hero")).toEqual(["hero.image=4x3"]);
    expect(ratios("services", "cards")).toEqual(["cards.items.image=4x3"]);
    expect(ratios("services", "testimonials")).toEqual(["testimonials.items.image=1x1"]);
    expect(ratios("product", "hero")).toEqual(["hero.image=16x9"]);
    expect(ratios("product", "cards")).toEqual(["cards.items.image=1x1"]);
    expect(ratios("product", "gallery")).toEqual(["gallery.items=1x1"]);
    expect(ratios("campaign", "hero")).toEqual(["hero.image=16x9/4x5"]);
    expect(ratios("campaign", "cards")).toEqual(["cards.items.image=4x5"]);
    expect(ratios("campaign", "gallery")).toEqual(["gallery.items=4x5"]);
    expect(ratios("campaign", "testimonials")).toEqual(["testimonials.items.image=1x1"]);
  });

  it("has a ratio on every image and a mobile ratio only on the campaign hero", () => {
    for (const template of TEMPLATE_KEYS) {
      for (const [type, fields] of Object.entries(SECTION_FIELDS[template]) as [Section["type"], FieldDescriptor[]][]) {
        for (const { where, ratio, mobileRatio } of imageRatios(fields, type)) {
          expect(ratio, `${template}: ${where}`).toBeDefined();
          expect(mobileRatio !== undefined, `${template}: ${where} mobile`).toBe(template === "campaign" && type === "hero");
        }
      }
    }
  });

  it("describes the social image and favicon of the page settings", () => {
    expect(META_IMAGE_FIELDS.map(({ key, kind, ratio, optional }) => ({ key, kind, ratio, optional }))).toEqual([
      { key: "ogImage", kind: "image", ratio: "1.91x1", optional: true },
      { key: "favicon", kind: "image", ratio: "1x1", optional: true },
    ]);
    const meta = demoDocument("services", "Acme").meta;
    for (const field of META_IMAGE_FIELDS) expect(meta).toHaveProperty(field.key);
  });
});

describe("documentIssueMessage", () => {
  const doc = () => demoDocument("product", "Acme");
  const edit = (document: WebDocument, type: Section["type"], change: (s: Section) => object): unknown => ({
    ...document,
    sections: document.sections.map((s) => (s.type === type ? { ...s, ...change(s) } : s)),
  });
  const message = (input: unknown, template: TemplateKey = "product") => {
    const parsed = webDocumentSchema.safeParse(input);
    expect(parsed.success).toBe(false);
    return documentIssueMessage(template, input, parsed.error?.issues[0]);
  };

  it("names the section and the field of a too long text", () => {
    expect(message(edit(doc(), "hero", () => ({ title: "x".repeat(121) })))).toBe(
      "Portada · Título: máximo 120 caracteres.",
    );
  });

  it("numbers list items", () => {
    const input = edit(doc(), "faq", (s) => ({
      items: s.type === "faq" ? s.items.map((item, i) => (i === 1 ? { ...item, answer: 3 } : item)) : [],
    }));
    expect(message(input)).toBe("Preguntas frecuentes · Respuesta 2: no es válido.");
    const links = edit(doc(), "footer", (s) => ({
      links: s.type === "footer" ? [...s.links, { label: "", href: "#hero" }] : [],
    }));
    expect(message(links)).toMatch(/^Pie de página · Enlace \d+: obligatorio\.$/);
  });

  it("names nested lists and Spanish refinements", () => {
    const features = edit(doc(), "plans", (s) => ({
      items:
        s.type === "plans"
          ? s.items.map((item, i) => (i === 0 ? { ...item, features: Array(9).fill("x") } : item))
          : [],
    }));
    expect(message(features)).toBe("Planes · Plan 1 · Características: máximo 8 elementos.");
    const href = edit(doc(), "hero", () => ({ primaryCta: { label: "Ir", href: "javascript:alert(1)" } }));
    expect(message(href)).toBe("Portada · Botón principal: Enlace no permitido.");
    const submit = edit(demoDocument("services", "Acme"), "form", () => ({ submitLabel: " " }));
    expect(message(submit, "services")).toBe("Formulario de contacto · Texto del botón: obligatorio.");
  });

  it("uses the template's own section names, falling back to the generic one", () => {
    const services = demoDocument("services", "Acme");
    const longTitle = (type: Section["type"]) => edit(services, type, () => ({ title: "x".repeat(121) }));
    expect(message(longTitle("cards"), "services")).toBe("Servicios · Título: máximo 120 caracteres.");
    const campaignForm = edit(demoDocument("campaign", "Acme"), "form", () => ({ submitLabel: "" }));
    expect(message(campaignForm, "campaign")).toBe("Inscripción · Texto del botón: obligatorio.");
    // product has no stats section: the generic label is used.
    expect(message(longTitle("stats"), "product")).toBe("Cifras · Título: máximo 120 caracteres.");
  });

  it("reports a meta image crop outside the image with the crop message", () => {
    const crop = { x: 0.5, y: 0, width: 0.6, height: 1 };
    const input = { ...doc(), meta: { ...doc().meta, ogImage: { media: null, crop } } };
    const parsed = webDocumentSchema.safeParse(input);
    expect(parsed.error?.issues[0]?.path).toEqual(["meta", "ogImage", "crop"]);
    expect(message(input)).toBe("El encuadre se sale de la imagen");
  });

  it("falls back to a Spanish message when the path cannot be mapped", () => {
    expect(message({ ...doc(), sections: "nope" })).toBe("El contenido de la landing no es válido.");
    expect(message(null)).toBe("El contenido de la landing no es válido.");
    const meta = { ...doc().meta, seoTitle: 1 };
    expect(message({ ...doc(), meta })).toBe("El contenido de la landing no es válido.");
    const [first, ...rest] = doc().sections;
    expect(message({ ...doc(), sections: [first, { ...first, type: "unknown" }, ...rest] })).toBe(
      "El contenido de la landing no es válido.",
    );
    expect(documentIssueMessage("product", doc(), undefined)).toBe("El contenido de la landing no es válido.");
  });
});

describe("link descriptors", () => {
  // Links reached through the descriptors, so a new link field cannot skip mapSectionLinks (anchor and scheme checks).
  function describedLinks(value: unknown, fields: FieldDescriptor[]): unknown[] {
    return fields.flatMap((field) => {
      const own = field.key === "" ? value : (value as Record<string, unknown>)[field.key];
      if (field.kind === "link") return own ? [own] : [];
      if (field.kind !== "items") return [];
      return (own as unknown[]).flatMap((item) => describedLinks(item, field.itemFields ?? []));
    });
  }

  // Fills every empty optional link (demo cards have none), so each link field is exercised.
  function withEveryLink(value: unknown, fields: FieldDescriptor[]): unknown {
    if (typeof value !== "object" || value === null) return value;
    const copy = { ...(value as Record<string, unknown>) };
    for (const field of fields) {
      if (field.key === "") continue;
      if (field.kind === "link") copy[field.key] ??= { label: "Ir", href: `#${field.key}` };
      if (field.kind === "items") {
        copy[field.key] = (copy[field.key] as unknown[]).map((item) => withEveryLink(item, field.itemFields ?? []));
      }
    }
    return copy;
  }

  it("every described link is one mapSectionLinks reaches", () => {
    for (const template of TEMPLATE_KEYS) {
      for (const demo of demoDocument(template, "Acme").sections) {
        const section = withEveryLink(demo, SECTION_FIELDS[template][demo.type]) as Section;
        const described = describedLinks(section, SECTION_FIELDS[template][section.type]);
        expect(described, `${template}: ${section.type}`).toEqual(sectionLinks(section));
      }
    }
  });
});
