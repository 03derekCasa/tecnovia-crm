import { demoDocument } from "../demo-content";
import type { ImageField, Section, SectionType, WebDocument } from "../document";
import { TEMPLATES, type TemplateKey } from "../templates";
import { SECTION_FIELDS } from "./fields";
import { pruneAllBrokenAnchors } from "./sections";

/** The section without the mobile images of slots that have no mobile image in `template`: the editor could neither
 * show nor remove them, yet the page would still serve them to phones. */
function dropHiddenMobileImages(section: Section, template: TemplateKey): Section {
  const record = { ...section } as Record<string, unknown>;
  for (const field of SECTION_FIELDS[template][section.type]) {
    if (field.kind !== "image" || field.mobileRatio) continue;
    const image = { ...(record[field.key] as ImageField) };
    delete image.mobileMedia;
    delete image.mobileCrop;
    record[field.key] = image;
  }
  return record as Section;
}

// Template change (spec 5): the target's demo document, with the source content for every shared section type.
// `prunedLinks` counts the links dropped or retargeted because their anchor does not exist in the target.
export function switchTemplate(
  doc: WebDocument,
  from: TemplateKey,
  to: TemplateKey,
  publicName: string,
): { document: WebDocument; lost: SectionType[]; prunedLinks: number } {
  if (from === to) return { document: structuredClone(doc), lost: [], prunedLinks: 0 };

  const rules = new Map(TEMPLATES[to].sections.map((r) => [r.type, r]));
  const source = structuredClone(doc.sections);
  const lost = [...new Set(source.map((s) => s.type))].filter((type) => !rules.has(type));

  const sections = demoDocument(to, publicName).sections.flatMap((demo): Section[] => {
    const rule = rules.get(demo.type);
    const matches = source.filter((s) => s.type === demo.type);
    if (!rule || matches.length === 0) return [demo];
    const kept = (rule.duplicable ? matches : matches.slice(0, 1)).map((s) => dropHiddenMobileImages(s, to));
    return rule.required ? kept.map((s) => ({ ...s, hidden: false })) : kept;
  });

  const pruned = pruneAllBrokenAnchors(sections);
  return {
    document: { schemaVersion: 1, meta: structuredClone(doc.meta), sections: pruned.sections },
    lost,
    prunedLinks: pruned.pruned,
  };
}
