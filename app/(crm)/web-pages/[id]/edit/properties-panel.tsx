"use client";

import { Card } from "@/components/ui/card";
import { sectionAnchors, type Section, type WebDocument } from "@/lib/web/document";
import { setImage, withSection, type FieldPath } from "@/lib/web/editor/field-edit";
import { SECTION_FIELDS } from "@/lib/web/editor/fields";
import { sectionLabel, type TemplateKey } from "@/lib/web/templates";
import { FieldEditor, type AnchorOption } from "./field-editor";
import type { ImageValue } from "./image-picker";

// In-page destinations: every visible section, numbered when its type repeats ("Servicios 2").
function anchorOptions(template: TemplateKey, document: WebDocument): AnchorOption[] {
  const anchors = sectionAnchors(document.sections);
  return document.sections.flatMap((section) => {
    const anchor = anchors[section.id];
    if (!anchor) return [];
    const n = anchor.slice(section.type.length + 1);
    return [{ href: `#${anchor}`, label: `${sectionLabel(template, section.type)}${n ? ` ${n}` : ""}` }];
  });
}

/** Fields of the selected section; every edit is reported as the whole new document, with the history group of the
 * text control it came from. */
export function PropertiesPanel({
  template,
  document,
  section,
  disabled,
  onChange,
}: {
  template: TemplateKey;
  document: WebDocument;
  section: Section | null;
  disabled: boolean;
  onChange: (document: WebDocument, group?: string) => void;
}) {
  if (!section) {
    return <Card className="p-4 text-xs text-secondary">Selecciona una sección para editar su contenido.</Card>;
  }
  const context = {
    section,
    anchors: anchorOptions(template, document),
    disabled,
    onChange: (next: Section, group?: string) => onChange(withSection(document, next), group),
    onImage: (path: FieldPath, value: ImageValue, slot: "desktop" | "mobile") =>
      onChange(setImage(document, section.id, path, value, slot)),
  };
  return (
    <Card className="space-y-4 p-4">
      <h3 className="text-xs font-bold text-ink">{sectionLabel(template, section.type)}</h3>
      {/* Keyed by section so link drafts do not leak into another section. */}
      <div key={section.id} className="space-y-4">
        {SECTION_FIELDS[template][section.type].map((field) => (
          <FieldEditor key={field.key} field={field} path={[field.key]} context={context} />
        ))}
      </div>
    </Card>
  );
}
