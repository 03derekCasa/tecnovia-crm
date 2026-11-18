import { demoDocument } from "../demo-content";
import type { Section, SectionType, WebDocument } from "../document";
import { TEMPLATES, type TemplateKey } from "../templates";
import { pruneBrokenAnchors } from "./sections";

// Template change (spec 5): the target's demo document, with the source content for every shared section type.
export function switchTemplate(
  doc: WebDocument,
  from: TemplateKey,
  to: TemplateKey,
  publicName: string,
): { document: WebDocument; lost: SectionType[] } {
  if (from === to) return { document: structuredClone(doc), lost: [] };

  const rules = new Map(TEMPLATES[to].sections.map((r) => [r.type, r]));
  const source = structuredClone(doc.sections);
  const lost = [...new Set(source.map((s) => s.type))].filter((type) => !rules.has(type));

  const sections = demoDocument(to, publicName).sections.flatMap((demo): Section[] => {
    const rule = rules.get(demo.type);
    const matches = source.filter((s) => s.type === demo.type);
    if (!rule || matches.length === 0) return [demo];
    const kept = rule.duplicable ? matches : matches.slice(0, 1);
    return rule.required ? kept.map((s) => ({ ...s, hidden: false })) : kept;
  });

  return {
    document: {
      schemaVersion: 1,
      meta: structuredClone(doc.meta),
      sections: sections.map((section) => pruneBrokenAnchors(section, sections)),
    },
    lost,
  };
}
