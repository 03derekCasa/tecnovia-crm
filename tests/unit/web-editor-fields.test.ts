import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { demoDocument } from "@/lib/web/demo-content";
import { imageFieldSchema, linkFieldSchema, sectionSchema, type Section } from "@/lib/web/document";
import { SECTION_FIELDS, type FieldDescriptor } from "@/lib/web/editor/fields";
import { TEMPLATE_KEYS } from "@/lib/web/templates";

type Path = (string | number)[];

// Fields the properties panel does not edit (identity, visibility and the plan highlight flag).
const NOT_DESCRIBED = new Set(["id", "type", "hidden", "featured"]);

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
