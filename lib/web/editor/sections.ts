import { demoDocument } from "../demo-content";
import {
  isSafeHref,
  MAX_SECTIONS,
  sectionAnchors,
  type LinkField,
  type Section,
  type SectionType,
  type WebDocument,
} from "../document";
import { DUPLICABLE_SECTIONS, FIXED_SECTIONS, TEMPLATES, type TemplateKey } from "../templates";

// Section operations of the editor. Every function returns a new document and throws on a forbidden operation.

export type SectionActions = {
  canMoveUp: boolean;
  canMoveDown: boolean;
  canDuplicate: boolean;
  canHide: boolean;
  canRemove: boolean;
};

const isFixed = (type: SectionType) => FIXED_SECTIONS.includes(type);

function locate(doc: WebDocument, id: string): { index: number; section: Section } {
  const index = doc.sections.findIndex((s) => s.id === id);
  const section = doc.sections[index];
  if (!section) throw new Error("La sección no existe.");
  return { index, section };
}

function withSections(doc: WebDocument, sections: Section[]): WebDocument {
  return { ...doc, sections };
}

// Fixed sections (header, hero, footer) never move and nothing moves across them.
function canMove(sections: Section[], index: number, direction: -1 | 1): boolean {
  const section = sections[index];
  const target = sections[index + direction];
  return !!section && !!target && !isFixed(section.type) && !isFixed(target.type);
}

function canDuplicate(doc: WebDocument, section: Section): boolean {
  return DUPLICABLE_SECTIONS.includes(section.type) && doc.sections.length < MAX_SECTIONS;
}

export function sectionActions(template: TemplateKey, doc: WebDocument, sectionId: string): SectionActions {
  const { index, section } = locate(doc, sectionId);
  const allowed = TEMPLATES[template].sections.some((r) => r.type === section.type);
  return {
    canMoveUp: canMove(doc.sections, index, -1),
    canMoveDown: canMove(doc.sections, index, 1),
    canDuplicate: allowed && canDuplicate(doc, section),
    canHide: !isFixed(section.type),
    canRemove: !isFixed(section.type),
  };
}

export function moveSection(doc: WebDocument, id: string, direction: -1 | 1): WebDocument {
  const { index, section } = locate(doc, id);
  const target = doc.sections[index + direction];
  if (!target || !canMove(doc.sections, index, direction)) throw new Error("No se puede mover esta sección.");
  return withSections(doc, doc.sections.with(index, target).with(index + direction, section));
}

export function duplicateSection(doc: WebDocument, id: string): WebDocument {
  const { index, section } = locate(doc, id);
  if (!canDuplicate(doc, section)) throw new Error("No se puede duplicar esta sección.");
  const copy: Section = { ...structuredClone(section), id: crypto.randomUUID() };
  return withSections(doc, doc.sections.toSpliced(index + 1, 0, copy));
}

export function toggleSectionHidden(doc: WebDocument, id: string): WebDocument {
  const { index, section } = locate(doc, id);
  if (isFixed(section.type)) throw new Error("Esta sección no se puede ocultar.");
  return withSections(doc, doc.sections.with(index, { ...section, hidden: !section.hidden }));
}

export function removeSection(doc: WebDocument, id: string): WebDocument {
  const { index, section } = locate(doc, id);
  if (isFixed(section.type)) throw new Error("Esta sección no se puede eliminar.");
  return withSections(doc, doc.sections.toSpliced(index, 1));
}

// Types the template allows that can be added: duplicable ones always, single ones only when missing.
export function addableSections(template: TemplateKey, doc: WebDocument): SectionType[] {
  if (doc.sections.length >= MAX_SECTIONS) return [];
  const present = new Set(doc.sections.map((s) => s.type));
  return TEMPLATES[template].sections
    .filter((r) => !isFixed(r.type) && (r.duplicable || !present.has(r.type)))
    .map((r) => r.type);
}

// Adds the template's demo content for `type` just before the footer.
export function addSection(template: TemplateKey, doc: WebDocument, type: SectionType): WebDocument {
  if (!addableSections(template, doc).includes(type)) throw new Error("No se puede añadir esta sección.");
  const header = doc.sections.find((s) => s.type === "header");
  const demo = demoDocument(template, header?.type === "header" ? header.brand : "").sections.find(
    (s) => s.type === type,
  );
  if (!demo) throw new Error("No se puede añadir esta sección.");
  const footer = doc.sections.findIndex((s) => s.type === "footer");
  const at = footer === -1 ? doc.sections.length : footer;
  const sections = doc.sections.toSpliced(at, 0, demo);
  return withSections(doc, sections.with(at, pruneBrokenAnchors(demo, sections)));
}

// Drops (or, when the link is mandatory, points to the hero) links to anchors missing from `sections`.
export function pruneBrokenAnchors(section: Section, sections: Section[]): Section {
  const anchors = Object.values(sectionAnchors(sections));
  const ok = (link: LinkField) => isSafeHref(link.href, anchors);
  const keep = (link: LinkField | null) => (link && ok(link) ? link : null);
  switch (section.type) {
    case "header":
      return { ...section, links: section.links.filter(ok), cta: keep(section.cta) };
    case "hero":
      return { ...section, primaryCta: keep(section.primaryCta), secondaryCta: keep(section.secondaryCta) };
    case "value":
      return { ...section, cta: keep(section.cta) };
    case "cards":
      return {
        ...section,
        items: section.items.map(({ link, ...item }) => (link && ok(link) ? { ...item, link } : item)),
      };
    case "plans":
      return { ...section, items: section.items.map((item) => ({ ...item, cta: keep(item.cta) })) };
    case "cta":
      return ok(section.cta) ? section : { ...section, cta: { ...section.cta, href: "#hero" } };
    case "footer":
      return { ...section, links: section.links.filter(ok) };
    default:
      return section;
  }
}
