import {
  isSafeHref,
  sectionSchema,
  type ImageField,
  type LinkField,
  type MediaRef,
  type Section,
  type WebDocument,
} from "../document";
import type { Crop } from "../media/variants";
import type { FieldDescriptor } from "./fields";

// Edits of the properties panel. Every function returns a new section (only the objects on the path are copied) and
// throws on a forbidden operation.

/** Keys and list indexes from the section root to a value. */
export type FieldPath = (string | number)[];

export const UNSAFE_LINK_MESSAGE = "Enlace no permitido";
export const MISSING_LINK_MESSAGE = "La dirección es obligatoria.";

type Container = Record<string | number, unknown> | unknown[];

/** Path of a descriptor below `parent`; the "" key is the list item itself. */
export function fieldPath(parent: FieldPath, field: FieldDescriptor): FieldPath {
  return field.key === "" ? parent : [...parent, field.key];
}

export function valueAt(value: unknown, path: FieldPath): unknown {
  return path.reduce<unknown>((current, key) => (current as Record<string | number, unknown> | undefined)?.[key], value);
}

// `undefined` removes the key.
function setIn(value: unknown, path: FieldPath, next: unknown): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return next;
  const container = value as Container;
  const child = setIn((container as Record<string | number, unknown>)[key], rest, next);
  if (Array.isArray(container)) return container.with(key as number, child);
  const copy = { ...container };
  if (child === undefined) delete copy[key];
  else copy[key] = child;
  return copy;
}

export function setField(section: Section, path: FieldPath, value: unknown): Section {
  return setIn(section, path, value) as Section;
}

function listAt(section: Section, path: FieldPath): unknown[] {
  const list = valueAt(section, path);
  if (!Array.isArray(list)) throw new Error("La lista no existe.");
  return list;
}

// Whether the schema accepts null at `path` (nullable fields) rather than only leaving the key out (optional ones).
function acceptsNull(section: Section, path: FieldPath): boolean {
  const parsed = sectionSchema.safeParse(setField(section, path, null));
  return parsed.success || !parsed.error.issues.some((issue) => path.every((key, i) => issue.path[i] === key));
}

/** Removes an optional value: null where the schema allows it, else the key is left out. */
export function clearField(section: Section, path: FieldPath): Section {
  return setField(section, path, acceptsNull(section, path) ? null : undefined);
}

/** Value of a new field: empty texts, no image and a link to the hero, which every page has. */
export function emptyValue(field: FieldDescriptor): unknown {
  switch (field.kind) {
    case "text":
    case "textarea":
      return "";
    case "toggle":
      return false;
    case "items":
      return [];
    case "image":
      return { media: null, alt: "" };
    case "link":
      return { label: field.label, href: "#hero" };
  }
}

/** Appends an empty item to the list at `path`; optional fields of the item start empty (null or left out). */
export function addItem(section: Section, path: FieldPath, field: FieldDescriptor): Section {
  const list = listAt(section, path);
  if (list.length >= (field.maxItems ?? Infinity)) throw new Error("La lista está completa.");
  const fields = field.itemFields ?? [];
  const whole = fields.find((f) => f.key === "");
  const item = whole
    ? emptyValue(whole)
    : Object.fromEntries(fields.filter((f) => !f.optional).map((f) => [f.key, emptyValue(f)]));
  const itemPath = [...path, list.length];
  let next = setField(section, path, [...list, item]);
  if (!whole) {
    for (const f of fields.filter((f) => f.optional)) {
      if (acceptsNull(next, [...itemPath, f.key])) next = setField(next, [...itemPath, f.key], null);
    }
  }
  return next;
}

export function removeItem(section: Section, path: FieldPath, index: number): Section {
  const list = listAt(section, path);
  if (index < 0 || index >= list.length) throw new Error("El elemento no existe.");
  return setField(section, path, list.toSpliced(index, 1));
}

export function moveItem(section: Section, path: FieldPath, index: number, direction: -1 | 1): Section {
  const list = listAt(section, path);
  const target = index + direction;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) {
    throw new Error("No se puede mover este elemento.");
  }
  return setField(section, path, list.with(index, list[target]).with(target, list[index]));
}

/** Why a destination is not allowed, or null when it is a safe URL or the anchor of an existing section. */
export function linkError(href: string, anchors: string[]): string | null {
  if (href.trim() === "") return MISSING_LINK_MESSAGE;
  return isSafeHref(href, anchors) ? null : UNSAFE_LINK_MESSAGE;
}

/** A link edit is applied only when its destination is allowed. */
export function editLink(
  section: Section,
  path: FieldPath,
  link: LinkField,
  anchors: string[],
): { section: Section | null; error: string | null } {
  const error = linkError(link.href, anchors);
  return error ? { section: null, error } : { section: setField(section, path, link), error: null };
}

/** A destination being typed that is not allowed yet, with the stored href it was typed over. */
export type LinkDraft = { base: string; value: string };

/** The draft while the stored link is still the one it was typed over; once the link changes (undo, another item at
 * that place) it is discarded. */
export function activeDraft(draft: LinkDraft | null, href: string): string | null {
  return draft && draft.base === href ? draft.value : null;
}

/** The document with `section` replacing the section with the same id. */
export function withSection(doc: WebDocument, section: Section): WebDocument {
  return { ...doc, sections: doc.sections.map((s) => (s.id === section.id ? section : s)) };
}

/** The document with the desktop or mobile image (and its crop) at `path` of a section replaced. The alt text and the
 * other viewport's image are kept; an absent optional image is created with an empty alt text. */
export function setImage(
  doc: WebDocument,
  sectionId: string,
  path: FieldPath,
  value: { media: MediaRef | null; crop?: Crop | null },
  slot: "desktop" | "mobile",
): WebDocument {
  const section = doc.sections.find((s) => s.id === sectionId);
  if (!section) throw new Error("La sección no existe.");
  const current = (valueAt(section, path) as ImageField | undefined) ?? { media: null, alt: "" };
  const crop = value.crop ?? null;
  const image: ImageField =
    slot === "desktop"
      ? { ...current, media: value.media, crop }
      : { ...current, mobileMedia: value.media, mobileCrop: crop };
  return withSection(doc, setField(section, path, image));
}
