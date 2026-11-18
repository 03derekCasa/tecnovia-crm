import { clsx } from "clsx";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PALETTE_KEYS, PALETTES, type PaletteKey } from "@/lib/web/palettes";
import { TEMPLATES, type TemplateKey } from "@/lib/web/templates";
import { ScaledFrame } from "./scaled-frame";

// Template and palette choosers shared by the creation wizard and the editor's design dialog.

export const demoPreviewSrc = (template: TemplateKey, palette: PaletteKey) => `/web-render/demo/${template}/${palette}`;

/** A template card: demo preview with the given palette, name and description; the whole card selects it. */
export function TemplateOption({ template, palette, selected, disabled, onSelect, scale, height }: {
  template: TemplateKey;
  palette: PaletteKey;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  /** Size of the preview: scale of a 1280px wide viewport of `height` pixels. */
  scale: number;
  height: number;
}) {
  const { label, description } = TEMPLATES[template];
  return (
    <div className={clsx("relative rounded-2xl border p-3", selected ? "border-ink" : "border-line-soft")}>
      <ScaledFrame src={demoPreviewSrc(template, palette)} title={`Vista previa de ${label}`} width={1280} height={height} scale={scale} lazy interactive={false} />
      <button type="button" aria-pressed={selected} disabled={disabled} onClick={onSelect} className="mt-3 block w-full text-left after:absolute after:inset-0 after:rounded-2xl disabled:cursor-not-allowed">
        <span className="flex items-center gap-2 text-sm font-bold text-ink">
          {selected && <Check size={14} aria-hidden="true" />}
          {label}
        </span>
        <span className="mt-1 block text-xs leading-5 text-secondary">{description}</span>
      </button>
    </div>
  );
}

/** The three palettes as toggle buttons with their main colours. */
export function PalettePicker({ value, disabled, onChange }: { value: PaletteKey | null; disabled?: boolean; onChange: (palette: PaletteKey) => void }) {
  return (
    <div role="group" aria-label="Paleta" className="flex flex-wrap gap-2">
      {PALETTE_KEYS.map((key) => (
        <Button key={key} type="button" size="sm" variant={value === key ? "primary" : "secondary"} aria-pressed={value === key} disabled={disabled} onClick={() => onChange(key)}>
          <span className="flex" aria-hidden="true">
            {(["primary", "accent", "secondary", "background"] as const).map((token) => (
              <span key={token} className="-ml-1 h-4 w-4 rounded-full border border-white first:ml-0" style={{ backgroundColor: PALETTES[key].tokens[token] }} />
            ))}
          </span>
          {PALETTES[key].label}
        </Button>
      ))}
    </div>
  );
}
