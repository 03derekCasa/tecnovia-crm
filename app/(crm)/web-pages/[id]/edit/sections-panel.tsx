"use client";

import { useState, type ReactNode } from "react";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { SectionType, WebDocument } from "@/lib/web/document";
import {
  addableSections,
  addSection,
  duplicateSection,
  moveSection,
  removeSection,
  sectionActions,
  toggleSectionHidden,
} from "@/lib/web/editor/sections";
import { sectionLabel, type TemplateKey } from "@/lib/web/templates";

export function IconButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid h-8 w-8 place-items-center rounded-lg text-secondary hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}

// Row names: the template's name, numbered when the type repeats ("Servicios 2") as the link destinations are, so
// every control has its own accessible name.
function sectionNames(template: TemplateKey, document: WebDocument): Record<string, string> {
  const seen = new Map<SectionType, number>();
  return Object.fromEntries(
    document.sections.map((section) => {
      const n = (seen.get(section.type) ?? 0) + 1;
      seen.set(section.type, n);
      return [section.id, `${sectionLabel(template, section.type)}${n > 1 ? ` ${n}` : ""}`];
    }),
  );
}

export function SectionsPanel({
  template,
  document,
  selectedId,
  disabled,
  onSelect,
  onChange,
}: {
  template: TemplateKey;
  document: WebDocument;
  selectedId: string | null;
  /** Locks every operation, e.g. after a version conflict. */
  disabled: boolean;
  onSelect: (id: string) => void;
  onChange: (document: WebDocument) => void;
}) {
  const [adding, setAdding] = useState(false);
  const addable = addableSections(template, document);
  const names = sectionNames(template, document);

  return (
    <Card className="flex min-h-0 flex-col p-3">
      <h3 className="px-1 pb-2 text-xs font-bold text-ink">Secciones</h3>
      <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {document.sections.map((section) => {
          const label = names[section.id]!;
          const can = sectionActions(template, document, section.id);
          const selected = section.id === selectedId;
          return (
            <li key={section.id} className={clsx("rounded-xl border p-1.5", selected ? "border-ink bg-panel" : "border-line-soft")}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onSelect(section.id)}
                className={clsx("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold", section.hidden ? "text-muted" : "text-ink")}
              >
                {label}
                {section.hidden && <span className="crm-status-neutral rounded-md px-1.5 py-0.5 text-[10px] font-bold">Oculta</span>}
              </button>
              <div className="flex flex-wrap gap-0.5">
                <IconButton label={`Subir ${label}`} disabled={disabled || !can.canMoveUp} onClick={() => onChange(moveSection(template, document, section.id, -1))}>
                  <ArrowUp size={14} aria-hidden="true" />
                </IconButton>
                <IconButton label={`Bajar ${label}`} disabled={disabled || !can.canMoveDown} onClick={() => onChange(moveSection(template, document, section.id, 1))}>
                  <ArrowDown size={14} aria-hidden="true" />
                </IconButton>
                <IconButton label={`Duplicar ${label}`} disabled={disabled || !can.canDuplicate} onClick={() => onChange(duplicateSection(template, document, section.id))}>
                  <Copy size={14} aria-hidden="true" />
                </IconButton>
                <IconButton
                  label={`${section.hidden ? "Mostrar" : "Ocultar"} ${label}`}
                  disabled={disabled || !can.canHide}
                  onClick={() => onChange(toggleSectionHidden(template, document, section.id))}
                >
                  {section.hidden ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}
                </IconButton>
                {disabled || !can.canRemove ? (
                  <IconButton label={`Eliminar ${label}`} disabled>
                    <Trash2 size={14} aria-hidden="true" />
                  </IconButton>
                ) : (
                  <ConfirmDialog
                    trigger={
                      <IconButton label={`Eliminar ${label}`} disabled={false}>
                        <Trash2 size={14} aria-hidden="true" />
                      </IconButton>
                    }
                    title={`Eliminar ${label}`}
                    description="La sección y su contenido se quitarán del borrador. Puedes recuperarla con Deshacer."
                    onConfirm={() => onChange(removeSection(template, document, section.id))}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="mt-3 border-t border-line-soft pt-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="w-full"
          aria-expanded={adding}
          aria-controls="add-section-menu"
          disabled={disabled || addable.length === 0}
          onClick={() => setAdding((open) => !open)}
        >
          <Plus size={14} aria-hidden="true" /> Añadir sección
        </Button>
        {adding && !disabled && (
          <ul id="add-section-menu" aria-label="Secciones disponibles" className="mt-2 space-y-1">
            {addable.map((type) => (
              <li key={type}>
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    onChange(addSection(template, document, type));
                  }}
                  className="w-full rounded-lg px-2 py-1.5 text-left text-xs font-semibold text-secondary hover:bg-surface-hover hover:text-ink"
                >
                  {sectionLabel(template, type)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
