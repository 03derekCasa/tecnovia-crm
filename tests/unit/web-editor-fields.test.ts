import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { demoDocument } from "@/lib/web/demo-content";
import {
  imageFieldSchema,
  linkFieldSchema,
  sectionSchema,
  webDocumentSchema,
  type Section,
  type WebDocument,
} from "@/lib/web/document";
import { documentIssueMessage, SECTION_FIELDS, type FieldDescriptor } from "@/lib/web/editor/fields";
import { TEMPLATE_KEYS } from "@/lib/web/templates";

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
        const fields = SECTION_FIELDS[section.type];
        for (const field of fields) checkDescriptor(section, field, []);
      });
    }
  }

  it("describes every editable field of every section type", () => {
    for (const [type, fields] of Object.entries(SECTION_FIELDS) as [Section["type"], FieldDescriptor[]][]) {
      const shape = schemaOf(type).shape as Record<string, z.ZodType>;
      const keys = Object.keys(shape).filter((key) => !NOT_DESCRIBED.has(key));
      expect(fields.map((f) => f.key).sort(), type).toEqual(keys.sort());
      for (const field of fields) {
        if (field.kind !== "items") continue;
        const expected = elementKeys(shape[field.key]!).sort();
        expect(field.itemFields?.map((f) => f.key).sort(), `${type}.${field.key}`).toEqual(expected);
      }
    }
  });
});

describe("documentIssueMessage", () => {
  const doc = () => demoDocument("product", "Acme");
  const edit = (document: WebDocument, type: Section["type"], change: (s: Section) => object): unknown => ({
    ...document,
    sections: document.sections.map((s) => (s.type === type ? { ...s, ...change(s) } : s)),
  });
  const message = (input: unknown) => {
    const parsed = webDocumentSchema.safeParse(input);
    expect(parsed.success).toBe(false);
    return documentIssueMessage(input, parsed.error?.issues[0]);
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
    expect(message(submit)).toBe("Formulario · Texto del botón: obligatorio.");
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
    expect(documentIssueMessage(doc(), undefined)).toBe("El contenido de la landing no es válido.");
  });
});
