import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebMediaItem } from "@/lib/services/web/media";

vi.mock("server-only", () => ({}));

const { actions, storage } = vi.hoisted(() => ({
  actions: {
    createMediaUploadAction: vi.fn(),
    finalizeMediaUploadAction: vi.fn(),
    listPageMediaAction: vi.fn(),
    ensureVariantAction: vi.fn(),
  },
  storage: { from: vi.fn(), uploadToSignedUrl: vi.fn() },
}));

vi.mock("@/app/(crm)/web-pages/media-actions", () => actions);
vi.mock("@/app/(crm)/web-pages/actions", () => ({ updateWebPageSettingsAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: (bucket: string) => (storage.from(bucket), { uploadToSignedUrl: storage.uploadToSignedUrl }) } }),
}));

import { CropDialog } from "@/app/(crm)/web-pages/[id]/edit/crop-dialog";
import { PropertiesPanel } from "@/app/(crm)/web-pages/[id]/edit/properties-panel";
import { MediaPicker, PageMediaContext, uploadPageImage, type PageMedia } from "@/app/(crm)/web-pages/[id]/media-picker";
import { WebPageSettingsForm } from "@/app/(crm)/web-pages/[id]/settings-form";
import { demoDocument } from "@/lib/web/demo-content";
import type { Section, SectionType, WebDocument } from "@/lib/web/document";
import { setImage, withSection } from "@/lib/web/editor/field-edit";
import { META_IMAGE_FIELDS } from "@/lib/web/editor/fields";
import { adoptSavedDocument, createHistory, historyReducer } from "@/lib/web/editor/history";
import { cropFromPercentages, cropToPercentages, variantKey } from "@/lib/web/media/variants";
import { ACCEPTED_IMAGE_TYPES, FORMAT_MESSAGE, MAX_BYTES, SIZE_MESSAGE, validateImageFile } from "@/lib/web/media/upload-rules";
import type { TemplateKey } from "@/lib/web/templates";

const PAGE_ID = "6f1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";
const MEDIA_ID = "7a1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";

const item = (overrides: Partial<WebMediaItem> = {}): WebMediaItem => ({
  id: MEDIA_ID,
  width: 2000,
  height: 1500,
  alt: "",
  originalName: "foto.jpg",
  thumbnailUrl: "https://signed.test/thumb.webp",
  sourceUrl: "https://signed.test/source.webp",
  ...overrides,
});

const uploadRef = { source: "upload" as const, id: MEDIA_ID, variant: variantKey("4x3", null), widths: [640, 1280] };

function withMedia(children: ReactNode, items: WebMediaItem[] | null = [item()], error: string | null = null) {
  const value: PageMedia = { pageId: PAGE_ID, items, error, add: () => {} };
  return renderToStaticMarkup(<PageMediaContext value={value}>{children}</PageMediaContext>);
}

function sectionOf(doc: WebDocument, type: SectionType): Section {
  const section = doc.sections.find((s) => s.type === type);
  if (!section) throw new Error(`missing ${type}`);
  return section;
}

const panel = (doc: WebDocument, section: Section, template: TemplateKey = "services", items?: WebMediaItem[]) =>
  withMedia(<PropertiesPanel template={template} document={doc} section={section} disabled={false} onChange={() => {}} />, items);

/** Visible texts of the buttons, with whether each is disabled. */
function buttons(html: string): { text: string; disabled: boolean }[] {
  return [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attrs = "", inner = ""]) => ({
    text: inner.replace(/<[^>]+>/g, "").trim(),
    disabled: attrs.includes('disabled=""'),
  }));
}
const texts = (html: string) => buttons(html).map((b) => b.text);

describe("image fields of the properties panel", () => {
  const services = demoDocument("services", "Acme");

  it("offers change and framing on a required slot, without removal, and frames only uploads", () => {
    const html = panel(services, sectionOf(services, "hero"));
    expect(texts(html)).toEqual(expect.arrayContaining(["Cambiar imagen", "Ajustar encuadre"]));
    expect(texts(html)).not.toContain("Quitar imagen");
    // Demo images have no source to frame.
    expect(buttons(html).find((b) => b.text === "Ajustar encuadre")!.disabled).toBe(true);
    expect(html).toContain('src="/web-demo/services-hero.svg"');
    expect(html).not.toContain("Podrás cambiar la imagen");
  });

  it("offers removal on optional slots that hold an image", () => {
    const html = panel(services, sectionOf(services, "cards"));
    expect(texts(html).filter((t) => t === "Quitar imagen").length).toBeGreaterThan(0);
  });

  it("shows an uploaded image with the media list thumbnail and enables framing", () => {
    const hero = sectionOf(services, "hero");
    const doc = setImage(services, hero.id, ["image"], { media: uploadRef, crop: null }, "desktop");
    const html = panel(doc, sectionOf(doc, "hero"));
    expect(html).toContain('src="https://signed.test/thumb.webp"');
    expect(buttons(html).find((b) => b.text === "Ajustar encuadre")!.disabled).toBe(false);
  });

  it("never renders an empty src when the thumbnail is missing", () => {
    const hero = sectionOf(services, "hero");
    const doc = setImage(services, hero.id, ["image"], { media: uploadRef, crop: null }, "desktop");
    for (const items of [[item({ thumbnailUrl: "" })], []]) {
      const html = panel(doc, sectionOf(doc, "hero"), "services", items);
      expect(html).not.toContain('src=""');
      expect(html).toContain("Vista previa no disponible");
    }
  });

  it("adds the mobile image block only where the template has a mobile ratio", () => {
    expect(panel(services, sectionOf(services, "hero"))).not.toContain("Imagen para móvil");
    const campaign = demoDocument("campaign", "Acme");
    const hero = sectionOf(campaign, "hero");
    const html = panel(campaign, hero, "campaign");
    expect(html).toContain("Imagen para móvil");
    expect(texts(html).filter((t) => t === "Cambiar imagen")).toHaveLength(2);
    expect(texts(html)).toContain("Usar la misma que en escritorio");

    const mobileRef = { ...uploadRef, variant: variantKey("4x5", null) };
    const withMobile = setImage(campaign, hero.id, ["image"], { media: mobileRef, crop: null }, "mobile");
    const same = buttons(panel(withMobile, sectionOf(withMobile, "hero"), "campaign")).find((b) => b.text === "Usar la misma que en escritorio");
    expect(same?.disabled).toBe(false);
    // Without a mobile image the desktop one is already used.
    const noMobile = setImage(campaign, hero.id, ["image"], { media: null }, "mobile");
    const bare = panel(noMobile, sectionOf(noMobile, "hero"), "campaign");
    expect(buttons(bare).find((b) => b.text === "Usar la misma que en escritorio")!.disabled).toBe(true);
    expect(bare).toContain("Se usa la imagen de escritorio");
  });

  it("keeps the alt text control", () => {
    expect(panel(services, sectionOf(services, "hero"))).toMatch(/<label[^>]*>Texto alternativo<\/label>/);
  });

  it("asks for an image on an optional slot without one", () => {
    const cards = sectionOf(services, "cards") as Extract<Section, { type: "cards" }>;
    const bare = withSection(services, { ...cards, items: cards.items.map(({ title, text }) => ({ title, text })) });
    const html = panel(bare, sectionOf(bare, "cards"));
    expect(html).toContain("Sin imagen");
    expect(texts(html)).not.toContain("Quitar imagen");
  });
});

describe("media picker", () => {
  const picker = (items: WebMediaItem[] | null, error: string | null = null) =>
    withMedia(<MediaPicker onChoose={() => {}} onClose={() => {}} />, items, error);

  it("uploads only JPEG, PNG and WebP and lists this landing's images", () => {
    const html = picker([item(), item({ id: "8a1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e", originalName: null, thumbnailUrl: "" })]);
    expect(html).toMatch(/<label[^>]*for="([^"]+)"[^>]*>Subir imagen<\/label>/);
    const id = html.match(/<label[^>]*for="([^"]+)"[^>]*>Subir imagen<\/label>/)![1];
    expect(html).toMatch(new RegExp(`<input[^>]*type="file"[^>]*id="${id}"|<input[^>]*id="${id}"[^>]*type="file"`));
    expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(html).toContain("Imágenes de esta landing");
    expect(html).toContain('src="https://signed.test/thumb.webp"');
    expect(html).toContain('aria-label="Usar foto.jpg"');
    expect(html).toContain('aria-label="Usar imagen 2"');
    expect(html).not.toContain('src=""');
  });

  it("says when there are no images, while loading and on a load error", () => {
    expect(picker([])).toContain("Aún no hay imágenes en esta landing.");
    expect(picker(null)).toContain("Cargando imágenes…");
    expect(picker(null, "No se pudieron cargar las imágenes.")).toContain("No se pudieron cargar las imágenes.");
  });
});

describe("upload rules", () => {
  it("accepts the three image types up to 10 MB", () => {
    expect(ACCEPTED_IMAGE_TYPES.join(",")).toBe("image/jpeg,image/png,image/webp");
    expect(validateImageFile({ type: "image/png", size: MAX_BYTES })).toBeNull();
    expect(validateImageFile({ type: "image/svg+xml", size: 10 })).toBe(FORMAT_MESSAGE);
    expect(validateImageFile({ type: "", size: 10 })).toBe(FORMAT_MESSAGE);
    expect(validateImageFile({ type: "image/jpeg", size: MAX_BYTES + 1 })).toBe(SIZE_MESSAGE);
  });
});

describe("uploadPageImage", () => {
  const file = new File(["x"], "foto.jpg", { type: "image/jpeg" });
  beforeEach(() => {
    vi.clearAllMocks();
    actions.createMediaUploadAction.mockResolvedValue({ ok: true, message: "", data: { path: "p/originals/u", token: "tok" } });
    actions.finalizeMediaUploadAction.mockResolvedValue({ ok: true, message: "Imagen subida", data: { media: item() } });
    storage.uploadToSignedUrl.mockResolvedValue({ data: {}, error: null });
  });

  it("uploads to the signed URL, then finalizes, reporting each stage", async () => {
    const stages: string[] = [];
    const result = await uploadPageImage(PAGE_ID, file, (stage) => stages.push(stage));
    expect(actions.createMediaUploadAction).toHaveBeenCalledWith(PAGE_ID, { size: 1 });
    expect(storage.from).toHaveBeenCalledWith("web-media");
    expect(storage.uploadToSignedUrl).toHaveBeenCalledWith("p/originals/u", "tok", file, { contentType: "image/jpeg" });
    expect(actions.finalizeMediaUploadAction).toHaveBeenCalledWith(PAGE_ID, { path: "p/originals/u", fileName: "foto.jpg" });
    expect(result).toEqual({ ok: true, media: item() });
    expect(stages).toEqual(["Subiendo imagen…", "Procesando imagen…"]);
  });

  it("refuses a wrong type before asking the server", async () => {
    const svg = new File(["<svg/>"], "logo.jpg", { type: "image/svg+xml" });
    expect(await uploadPageImage(PAGE_ID, svg, () => {})).toEqual({ ok: false, message: FORMAT_MESSAGE });
    expect(actions.createMediaUploadAction).not.toHaveBeenCalled();
  });

  it("returns the server's Spanish messages and storage failures", async () => {
    actions.finalizeMediaUploadAction.mockResolvedValueOnce({ ok: false, message: FORMAT_MESSAGE });
    expect(await uploadPageImage(PAGE_ID, file, () => {})).toEqual({ ok: false, message: FORMAT_MESSAGE });
    storage.uploadToSignedUrl.mockResolvedValueOnce({ data: null, error: new Error("network") });
    expect(await uploadPageImage(PAGE_ID, file, () => {})).toEqual({ ok: false, message: "No se pudo subir la imagen." });
    storage.uploadToSignedUrl.mockRejectedValueOnce(new Error("offline"));
    expect(await uploadPageImage(PAGE_ID, file, () => {})).toEqual({ ok: false, message: "No se pudo subir la imagen." });
  });
});

describe("crop conversion", () => {
  it("turns react-easy-crop percentages into exact fractions", () => {
    expect(cropFromPercentages({ x: 25, y: 10, width: 50, height: 80 })).toEqual({ x: 0.25, y: 0.1, width: 0.5, height: 0.8 });
  });

  it("clamps to the image", () => {
    expect(cropFromPercentages({ x: -0.5, y: -2, width: 100.4, height: 100.0001 })).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(cropFromPercentages({ x: 60, y: 30, width: 50, height: 80 })).toEqual({ x: 0.6, y: 0.3, width: 0.4, height: 0.7 });
  });

  it("goes back to percentages to reopen a stored crop", () => {
    expect(cropToPercentages({ x: 0.25, y: 0.1, width: 0.5, height: 0.8 })).toEqual({ x: 25, y: 10, width: 50, height: 80 });
  });
});

describe("crop dialog", () => {
  it("has a labelled Zoom slider and the apply and cancel buttons", () => {
    const html = renderToStaticMarkup(
      <CropDialog imageUrl="https://signed.test/source.webp" ratio="4x3" initialCrop={null} pending={false} error={null} onApply={() => {}} onCancel={() => {}} />,
    );
    const id = html.match(/<label[^>]*for="([^"]+)"[^>]*>Zoom<\/label>/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toMatch(new RegExp(`<input[^>]*type="range"[^>]*id="${id}"|<input[^>]*id="${id}"[^>]*type="range"`));
    expect(texts(html)).toEqual(expect.arrayContaining(["Aplicar encuadre", "Cancelar"]));
    expect(html).toContain("Ajustar encuadre");
  });

  it("shows the server error", () => {
    const html = renderToStaticMarkup(
      <CropDialog imageUrl="https://signed.test/source.webp" ratio="1x1" initialCrop={null} pending error="El encuadre es demasiado pequeño para esta imagen." onApply={() => {}} onCancel={() => {}} />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("El encuadre es demasiado pequeño para esta imagen.");
    expect(buttons(html).find((b) => b.text.startsWith("Aplic"))!.disabled).toBe(true);
  });
});

describe("settings form images", () => {
  const form = (meta: WebDocument["meta"] | null) =>
    renderToStaticMarkup(<WebPageSettingsForm pageId={PAGE_ID} draftVersion={1} meta={meta} slug="acme" slugLocked={false} />);

  it("renders the social image and favicon fields from META_IMAGE_FIELDS", () => {
    const html = form(null);
    expect(META_IMAGE_FIELDS.map((f) => [f.label, f.ratio])).toEqual([
      ["Imagen para redes sociales", "1.91x1"],
      ["Icono de la pestaña (favicon)", "1x1"],
    ]);
    for (const field of META_IMAGE_FIELDS) expect(html).toContain(field.label);
    expect(texts(html).filter((t) => t === "Cambiar imagen")).toHaveLength(2);
    // Nothing set yet: nothing to frame or remove.
    expect(texts(html)).not.toContain("Quitar imagen");
  });

  it("offers removal of a set social image", () => {
    const meta = demoDocument("services", "Acme").meta;
    const html = form({ ...meta, ogImage: { media: { ...uploadRef, variant: variantKey("1.91x1", null) }, crop: null } });
    expect(texts(html)).toContain("Quitar imagen");
  });
});

describe("adopting the document saved by a template change", () => {
  const doc = demoDocument("services", "Acme");
  const saved = demoDocument("product", "Acme");

  it("resets the history with the saved document while nothing changed meanwhile", () => {
    const history = historyReducer(createHistory({ document: demoDocument("services", "Old"), palette: "corporate_blue" }), {
      type: "reset",
      snapshot: { document: doc, palette: "natural_earth" },
    });
    const next = adoptSavedDocument(history, doc, saved);
    expect(next.present).toEqual({ document: saved, palette: "natural_earth" });
    expect(next.past).toEqual([]);
  });

  it("keeps newer edits", () => {
    const history = createHistory({ document: doc, palette: "corporate_blue" });
    expect(adoptSavedDocument(history, demoDocument("services", "Other"), saved)).toBe(history);
  });
});
