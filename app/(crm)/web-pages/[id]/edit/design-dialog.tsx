"use client";

import { useState } from "react";
import { Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { WebDocument } from "@/lib/web/document";
import { switchTemplate } from "@/lib/web/editor/template-switch";
import type { PaletteKey } from "@/lib/web/palettes";
import { sectionLabel, TEMPLATE_KEYS, TEMPLATES, type TemplateKey } from "@/lib/web/templates";
import { PalettePicker, TemplateOption } from "../../design-pickers";

export type TemplateSwitch = ReturnType<typeof switchTemplate>;

const list = new Intl.ListFormat("es", { type: "conjunction" });

/** What a template change removes: the lost sections (named as in `from`) and the links that would break. */
export function templateChangeNotes(from: TemplateKey, result: TemplateSwitch): string[] {
  const notes: string[] = [];
  if (result.lost.length > 0) {
    notes.push(`Se perderán estas secciones y su contenido: ${list.format(result.lost.map((type) => sectionLabel(from, type)))}.`);
  }
  if (result.prunedLinks === 1) notes.push("Se quitará 1 enlace que apuntaba a una sección que no existirá.");
  if (result.prunedLinks > 1) {
    notes.push(`Se quitarán ${result.prunedLinks} enlaces que apuntaban a secciones que no existirán.`);
  }
  return notes;
}

export function TemplateChangeConfirmation({ from, to, result, onCancel, onConfirm }: {
  from: TemplateKey;
  to: TemplateKey;
  result: TemplateSwitch;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const notes = templateChangeNotes(from, result);
  return (
    <div className="mt-3 space-y-2 text-xs leading-5 text-secondary">
      <h4 className="text-sm font-bold text-ink">Cambiar a {TEMPLATES[to].label}</h4>
      <p>Se conserva el contenido de las secciones que comparten ambas plantillas.</p>
      {result.lost.length === 0 && <p>No se pierde ninguna sección.</p>}
      {notes.map((note) => (
        <p key={note} className="font-semibold text-clay-700">{note}</p>
      ))}
      <p>Después del cambio no podrás deshacer las ediciones anteriores.</p>
      <div className="flex justify-end gap-2 pt-4">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel}>Cancelar</Button>
        <Button type="button" size="sm" onClick={onConfirm}>Cambiar plantilla</Button>
      </div>
    </div>
  );
}

/** Template and palette of the page. A palette applies at once (undoable); a template change is confirmed first. */
export function DesignDialog({ template, palette, document, publicName, disabled, onPalette, onTemplate, onClose }: {
  template: TemplateKey;
  palette: PaletteKey;
  document: WebDocument;
  publicName: string;
  disabled: boolean;
  onPalette: (palette: PaletteKey) => void;
  onTemplate: (template: TemplateKey, result: TemplateSwitch) => void;
  onClose: () => void;
}) {
  const [target, setTarget] = useState<{ to: TemplateKey; result: TemplateSwitch } | null>(null);
  const choose = (to: TemplateKey) => {
    if (to !== template) setTarget({ to, result: switchTemplate(document, template, to, publicName) });
  };

  return (
    <Modal
      title="Plantilla y paleta"
      onClose={onClose}
      icon={<span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><Palette size={18} aria-hidden="true" /></span>}
    >
      {target ? (
        <TemplateChangeConfirmation
          from={template}
          to={target.to}
          result={target.result}
          onCancel={() => setTarget(null)}
          onConfirm={() => {
            onTemplate(target.to, target.result);
            setTarget(null);
          }}
        />
      ) : (
        <div className="mt-3 space-y-4">
          <section className="space-y-2">
            <h4 className="crm-label">Paleta</h4>
            <PalettePicker value={palette} disabled={disabled} onChange={(key) => key !== palette && onPalette(key)} />
          </section>
          <section className="space-y-2">
            <h4 className="crm-label">Plantilla</h4>
            <div role="group" aria-label="Plantilla" className="space-y-3">
              {TEMPLATE_KEYS.map((key) => (
                <TemplateOption key={key} template={key} palette={palette} selected={key === template} disabled={disabled} onSelect={() => choose(key)} scale={0.3} height={500} />
              ))}
            </div>
          </section>
        </div>
      )}
    </Modal>
  );
}
