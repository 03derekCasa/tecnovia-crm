"use client";

import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DOCUMENT_LIMITS, type ImageField, type LinkField, type Section } from "@/lib/web/document";
import {
  activeDraft,
  addItem,
  clearField,
  editLink,
  emptyValue,
  fieldPath,
  linkError,
  moveItem,
  removeItem,
  setField,
  valueAt,
  type FieldPath,
  type LinkDraft,
} from "@/lib/web/editor/field-edit";
import type { FieldDescriptor } from "@/lib/web/editor/fields";
import { TextField } from "../../text-field";
import { ImagePicker, type ImageValue } from "./image-picker";
import { IconButton } from "./sections-panel";

/** An in-page destination offered by link fields: `#anchor` and the section's name. */
export type AnchorOption = { href: string; label: string };

export type FieldContext = {
  section: Section;
  anchors: AnchorOption[];
  disabled: boolean;
  /** `group` names the text control being typed in, so its keystrokes are one undo step. */
  onChange: (section: Section, group?: string) => void;
  /** Replaces the desktop or mobile image at `path` (one undo step). */
  onImage: (path: FieldPath, value: ImageValue, slot: "desktop" | "mobile") => void;
};

type FieldProps = { field: FieldDescriptor; path: FieldPath; context: FieldContext };

const EXTERNAL = "";

const controlId = (context: FieldContext, path: FieldPath) => `field-${context.section.id}-${path.join("-")}`;

/** Editor of one descriptor at `path` of the selected section. */
export function FieldEditor({ field, path, context }: FieldProps) {
  const id = controlId(context, path);
  const value = valueAt(context.section, path);
  switch (field.kind) {
    case "text":
    case "textarea":
      return (
        <TextField
          id={id}
          label={field.label}
          value={value as string}
          maxLength={field.max!}
          counter
          multiline={field.kind === "textarea"}
          disabled={context.disabled}
          onChange={(text) => context.onChange(setField(context.section, path, text), id)}
        />
      );
    case "toggle":
      return (
        <label htmlFor={id} className="flex items-center gap-2 text-xs font-semibold text-ink">
          <input
            id={id}
            type="checkbox"
            checked={value as boolean}
            disabled={context.disabled}
            onChange={(e) => context.onChange(setField(context.section, path, e.target.checked))}
          />
          {field.label}
        </label>
      );
    case "link":
      return <LinkEditor field={field} path={path} context={context} />;
    case "image":
      return <ImageEditor field={field} path={path} context={context} />;
    case "items":
      return <ItemsEditor field={field} path={path} context={context} />;
  }
}

function Group({ label, children, actions }: { label: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-xl border border-line-soft p-3">
      <legend className="px-1 text-xs font-bold text-ink">{label}</legend>
      {actions && <div className="flex flex-wrap justify-end gap-1">{actions}</div>}
      {children}
    </fieldset>
  );
}

function LinkEditor({ field, path, context }: FieldProps) {
  const id = controlId(context, path);
  const link = valueAt(context.section, path) as LinkField | null | undefined;
  // Destination being typed that is not allowed yet: shown with its error, never written to the document.
  const [draft, setDraft] = useState<LinkDraft | null>(null);

  if (!link) {
    return (
      <Group label={field.label}>
        <Button type="button" variant="secondary" size="sm" disabled={context.disabled} onClick={() => context.onChange(setField(context.section, path, emptyValue(field)))}>
          <Plus size={14} aria-hidden="true" /> Añadir {field.label.toLowerCase()}
        </Button>
      </Group>
    );
  }

  const anchorNames = context.anchors.map((a) => a.href.slice(1));
  const draftHref = activeDraft(draft, link.href);
  const href = draftHref ?? link.href;
  const external = draftHref !== null || !context.anchors.some((a) => a.href === link.href);
  const error = linkError(href, anchorNames) ?? undefined;

  const setHref = (next: string, group?: string) => {
    const result = editLink(context.section, path, { ...link, href: next }, anchorNames);
    if (result.section) context.onChange(result.section, group);
    setDraft(result.section ? null : { base: link.href, value: next });
  };
  const setDestination = (next: string) => {
    if (next !== EXTERNAL) return setHref(next);
    setDraft({ base: link.href, value: link.href.startsWith("#") ? "" : link.href });
  };

  return (
    <Group
      label={field.label}
      actions={field.optional && (
        <IconButton label={`Quitar ${field.label}`} disabled={context.disabled} onClick={() => { setDraft(null); context.onChange(clearField(context.section, path)); }}>
          <X size={14} aria-hidden="true" />
        </IconButton>
      )}
    >
      <TextField
        id={`${id}-label`}
        label="Texto del enlace"
        value={link.label}
        maxLength={DOCUMENT_LIMITS.label}
        counter
        disabled={context.disabled}
        onChange={(label) => context.onChange(setField(context.section, path, { ...link, label }), `${id}-label`)}
      />
      <div>
        <label htmlFor={`${id}-destination`} className="crm-label">Destino</label>
        <select
          id={`${id}-destination`}
          value={external ? EXTERNAL : link.href}
          disabled={context.disabled}
          onChange={(e) => setDestination(e.target.value)}
          className="crm-field"
        >
          {context.anchors.map((anchor) => (
            <option key={anchor.href} value={anchor.href}>{anchor.label}</option>
          ))}
          <option value={EXTERNAL}>Dirección web, correo o teléfono</option>
        </select>
      </div>
      {external && (
        <TextField
          id={`${id}-href`}
          label="Dirección"
          value={href}
          maxLength={DOCUMENT_LIMITS.href}
          placeholder="https://"
          help="Empieza por https://, mailto: o tel:"
          error={error}
          disabled={context.disabled}
          onChange={(next) => setHref(next, `${id}-href`)}
        />
      )}
    </Group>
  );
}

function ImageEditor({ field, path, context }: FieldProps) {
  const id = controlId(context, path);
  const image = valueAt(context.section, path) as ImageField | undefined;
  const { disabled, onImage } = context;
  return (
    <Group label={field.label}>
      <ImagePicker
        ratio={field.ratio!}
        value={{ media: image?.media ?? null, crop: image?.crop ?? null }}
        removable={field.optional === true}
        disabled={disabled}
        onChange={(value) => onImage(path, value, "desktop")}
      />
      {image && (
        <TextField
          id={`${id}-alt`}
          label="Texto alternativo"
          value={image.alt}
          maxLength={DOCUMENT_LIMITS.item}
          counter
          disabled={disabled}
          onChange={(alt) => context.onChange(setField(context.section, path, { ...image, alt }), `${id}-alt`)}
        />
      )}
      {field.mobileRatio && (
        <Group label="Imagen para móvil">
          <ImagePicker
            ratio={field.mobileRatio}
            value={{ media: image?.mobileMedia ?? null, crop: image?.mobileCrop ?? null }}
            removable={false}
            disabled={disabled}
            emptyLabel="Se usa la imagen de escritorio"
            onChange={(value) => onImage(path, value, "mobile")}
          >
            <Button type="button" variant="ghost" size="sm" disabled={disabled || !image?.mobileMedia} onClick={() => onImage(path, { media: null, crop: null }, "mobile")}>
              Usar la misma que en escritorio
            </Button>
          </ImagePicker>
        </Group>
      )}
    </Group>
  );
}

function ItemsEditor({ field, path, context }: FieldProps) {
  const list = valueAt(context.section, path) as unknown[];
  const max = field.maxItems!;
  const { section, disabled, onChange } = context;
  // Items have no ids: a move or removal remounts them, so per-item state (link drafts) does not land on another one.
  const [generation, setGeneration] = useState(0);
  const reorder = (next: Section) => {
    onChange(next);
    setGeneration((g) => g + 1);
  };
  return (
    <fieldset className="space-y-3">
      <legend className="flex w-full items-baseline justify-between gap-2">
        <span className="crm-label">{field.label}</span>
        <span className="crm-help tabular-nums">{list.length}/{max}</span>
      </legend>
      <ol className="space-y-3">
        {list.map((_, index) => {
          const name = `${field.itemLabel} ${index + 1}`;
          const itemPath = [...path, index];
          return (
            <li key={`${generation}-${index}`}>
              <Group
                label={name}
                actions={
                  <>
                    <IconButton label={`Subir ${name}`} disabled={disabled || index === 0} onClick={() => reorder(moveItem(section, path, index, -1))}>
                      <ArrowUp size={14} aria-hidden="true" />
                    </IconButton>
                    <IconButton label={`Bajar ${name}`} disabled={disabled || index === list.length - 1} onClick={() => reorder(moveItem(section, path, index, 1))}>
                      <ArrowDown size={14} aria-hidden="true" />
                    </IconButton>
                    <IconButton label={`Eliminar ${name}`} disabled={disabled} onClick={() => reorder(removeItem(section, path, index))}>
                      <Trash2 size={14} aria-hidden="true" />
                    </IconButton>
                  </>
                }
              >
                {field.itemFields?.map((inner) => (
                  <FieldEditor key={inner.key} field={inner} path={fieldPath(itemPath, inner)} context={context} />
                ))}
              </Group>
            </li>
          );
        })}
      </ol>
      <Button type="button" variant="secondary" size="sm" className="w-full" disabled={disabled || list.length >= max} onClick={() => onChange(addItem(section, path, field))}>
        <Plus size={14} aria-hidden="true" /> Añadir {field.itemLabel}
      </Button>
    </fieldset>
  );
}
