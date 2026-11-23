import type { ImageField, MediaRef, WebDocument } from "../document";
import { META_IMAGE_FIELDS, SECTION_FIELDS, type FieldDescriptor } from "../editor/fields";
import { sectionLabel, type TemplateKey } from "../templates";
import type { Crop, ImageRatio } from "./variants";

// Every image a document shows, with the ratio its template slot frames it in. The field descriptors are the single
// description of where images live; templates only differ in ratios.

export type ImageSlot = {
  /** "Portada · Imagen", "Servicios · Tarjeta 2 · Imagen", "Ajustes de la página · Imagen para redes sociales". */
  label: string;
  /** Null for the page settings (social image, favicon). */
  sectionId: string | null;
  hidden: boolean;
  ratio: ImageRatio;
  media: MediaRef | null;
  crop: Crop | null;
  alt: string;
};

export type UploadSlot = ImageSlot & { media: Extract<MediaRef, { source: "upload" }> };

/** Replacement for a slot's image; undefined keeps it. */
type SlotUpdate = { media: MediaRef | null; crop: Crop | null } | undefined;

const SETTINGS_LABEL = "Ajustes de la página";

function mapImageField(
  image: ImageField,
  field: FieldDescriptor,
  base: Omit<ImageSlot, "ratio" | "media" | "crop" | "alt">,
  fn: (slot: ImageSlot) => SlotUpdate,
): ImageField {
  const ratio = field.ratio!;
  let next = image;
  const desktop = fn({ ...base, ratio, media: image.media, crop: image.crop ?? null, alt: image.alt });
  if (desktop) next = { ...next, media: desktop.media, crop: desktop.crop };
  if (image.mobileMedia) {
    // Descriptors without a mobile slot still visit a stored mobile image (inside the desktop frame): template
    // switches drop those, but documentUploadRefs walks every document with the services descriptors.
    const mobile = fn({
      ...base,
      label: `${base.label} (móvil)`,
      ratio: field.mobileRatio ?? ratio,
      media: image.mobileMedia,
      crop: image.mobileCrop ?? null,
      alt: image.alt,
    });
    if (mobile) next = { ...next, mobileMedia: mobile.media, mobileCrop: mobile.crop };
  }
  return next;
}

/** The document with `fn` applied to every image slot (sections in order, then the page settings). */
export function mapImageSlots(
  doc: WebDocument,
  template: TemplateKey,
  fn: (slot: ImageSlot) => SlotUpdate,
): WebDocument {
  const sections = doc.sections.map((section) => {
    const fields = SECTION_FIELDS[template][section.type];
    const name = sectionLabel(template, section.type);
    const base = { sectionId: section.id, hidden: section.hidden };
    // Sections are a union: images are reached generically through the descriptor keys.
    const record = { ...section } as Record<string, unknown>;
    for (const field of fields) {
      if (field.kind === "image") {
        const label = `${name} · ${field.label}`;
        record[field.key] = mapImageField(record[field.key] as ImageField, field, { ...base, label }, fn);
      }
      const itemImage = field.kind === "items" ? field.itemFields?.find((f) => f.kind === "image") : undefined;
      if (!itemImage) continue;
      record[field.key] = (record[field.key] as Record<string, unknown>[]).map((item, index) => {
        const n = index + 1;
        if (itemImage.key === "") {
          const label = `${name} · ${itemImage.label} ${n}`;
          return mapImageField(item as ImageField, itemImage, { ...base, label }, fn);
        }
        const image = item[itemImage.key] as ImageField | undefined;
        if (!image) return item;
        const label = `${name} · ${field.itemLabel} ${n} · ${itemImage.label}`;
        return { ...item, [itemImage.key]: mapImageField(image, itemImage, { ...base, label }, fn) };
      });
    }
    return record as typeof section;
  });

  const meta = { ...doc.meta };
  for (const field of META_IMAGE_FIELDS) {
    const key = field.key as "ogImage" | "favicon";
    const update = fn({
      label: `${SETTINGS_LABEL} · ${field.label}`,
      sectionId: null,
      hidden: false,
      ratio: field.ratio!,
      media: meta[key].media,
      crop: meta[key].crop,
      alt: "",
    });
    if (update) meta[key] = update;
  }
  return { ...doc, meta, sections };
}

/** Every image slot of the document. */
export function imageSlots(doc: WebDocument, template: TemplateKey): ImageSlot[] {
  const slots: ImageSlot[] = [];
  mapImageSlots(doc, template, (slot) => void slots.push(slot));
  return slots;
}

/** Slots holding an uploaded image; `visibleOnly` leaves out hidden sections (the public page does not render them). */
export function uploadSlots(
  doc: WebDocument,
  template: TemplateKey,
  { visibleOnly = false }: { visibleOnly?: boolean } = {},
): UploadSlot[] {
  return imageSlots(doc, template).filter(
    (slot): slot is UploadSlot => slot.media?.source === "upload" && !(visibleOnly && slot.hidden),
  );
}

/** Uploaded images referenced anywhere in the document. Where images live does not depend on the template, so any
 * template's descriptors find them all. */
export function documentUploadRefs(doc: WebDocument): UploadSlot["media"][] {
  return uploadSlots(doc, "services").map((slot) => slot.media);
}
