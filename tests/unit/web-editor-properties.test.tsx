import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/app/(crm)/web-pages/media-actions", () => ({}));

import { DesignDialog, TemplateChangeConfirmation, templateChangeNotes } from "@/app/(crm)/web-pages/[id]/edit/design-dialog";
import { PropertiesPanel } from "@/app/(crm)/web-pages/[id]/edit/properties-panel";
import { PageMediaContext } from "@/app/(crm)/web-pages/[id]/media-picker";
import { demoDocument } from "@/lib/web/demo-content";
import { sectionSchema, type Section, type SectionType, type WebDocument } from "@/lib/web/document";
import {
  activeDraft,
  addItem,
  clearField,
  editLink,
  linkError,
  MISSING_LINK_MESSAGE,
  moveItem,
  removeItem,
  setField,
  setImage,
  UNSAFE_LINK_MESSAGE,
  withSection,
} from "@/lib/web/editor/field-edit";
import { SECTION_FIELDS, type FieldDescriptor } from "@/lib/web/editor/fields";
import { historyShortcut } from "@/lib/web/editor/history";
import { switchTemplate } from "@/lib/web/editor/template-switch";
import { checkSections, type TemplateKey } from "@/lib/web/templates";

const noop = () => {};

function sectionOf<T extends SectionType>(doc: WebDocument, type: T): Extract<Section, { type: T }> {
  const section = doc.sections.find((s) => s.type === type);
  if (!section) throw new Error(`missing ${type}`);
  return section as Extract<Section, { type: T }>;
}

const field = (type: SectionType, key: string): FieldDescriptor =>
  SECTION_FIELDS.services[type].find((f) => f.key === key)!;

const expectValid = (section: Section) => {
  const parsed = sectionSchema.safeParse(section);
  expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
};

const panel = (doc: WebDocument, section: Section | null, template: TemplateKey = "services", disabled = false) =>
  renderToStaticMarkup(
    <PageMediaContext value={{ pageId: "page-1", items: [], error: null, add: noop }}>
      <PropertiesPanel template={template} document={doc} section={section} disabled={disabled} onChange={noop} />
    </PageMediaContext>,
  );

/** Attributes of the <button> whose aria-label or visible text is `name`, or undefined. */
function button(html: string, name: string): string | undefined {
  for (const [, attrs = "", inner = ""] of html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)) {
    const text = inner.replace(/<[^>]+>/g, "").trim();
    if (attrs.includes(`aria-label="${name}"`) || text === name) return attrs;
  }
  return undefined;
}
const isDisabled = (html: string, name: string) => {
  const attrs = button(html, name);
  if (attrs === undefined) throw new Error(`no button ${name}`);
  return attrs.includes('disabled=""');
};

/** id of the control labelled `label`, asserting the <label for> exists. */
function controlId(html: string, label: string): string {
  const match = html.match(new RegExp(`<label[^>]*for="([^"]+)"[^>]*>${label}</label>`));
  if (!match) throw new Error(`no label ${label}`);
  return match[1]!;
}

describe("properties panel", () => {
  const doc = demoDocument("services", "Acme");
  const hero = sectionOf(doc, "hero");

  it("asks to select a section when none is selected", () => {
    expect(panel(doc, null)).toContain("Selecciona una sección para editar su contenido.");
  });

  it("renders the hero fields labelled, with n/max counters", () => {
    const html = panel(doc, hero);
    expect(html).toContain("Portada");
    for (const label of ["Antetítulo", "Título", "Texto"]) {
      const id = controlId(html, label);
      expect(html).toMatch(new RegExp(`id="${id}"`));
    }
    expect(html).toContain(`${hero.eyebrow.length}/40`);
    expect(html).toContain(`${hero.title.length}/120`);
    expect(html).toContain(`${hero.text.length}/600`);
    expect(html).toMatch(/<textarea[^>]*id="[^"]*text"/);
    // Links: label and destination, both labelled.
    expect(html).toContain("Botón principal");
    expect(controlId(html, "Texto del enlace")).toBeTruthy();
    expect(controlId(html, "Destino")).toBeTruthy();
    // Image: thumbnail, alt text with counter and the image controls (web-editor-media.test.tsx).
    expect(html).toContain(`src="/web-demo/services-hero.svg"`);
    expect(controlId(html, "Texto alternativo")).toBeTruthy();
    expect(html).toContain(`${hero.image.alt.length}/300`);
    expect(button(html, "Cambiar imagen")).toBeDefined();
  });

  it("offers existing section anchors as destinations", () => {
    const html = panel(doc, hero);
    expect(html).toContain('<option value="#faq">Preguntas frecuentes</option>');
    expect(html).toContain("Dirección web, correo o teléfono");
  });

  it("shows Enlace no permitido for a stored link that is not safe", () => {
    const broken = { ...hero, primaryCta: { label: "Ir", href: "#missing" } };
    const html = panel(withSection(doc, broken), broken);
    expect(html).toContain(UNSAFE_LINK_MESSAGE);
    expect(html).toContain('aria-invalid="true"');
  });

  it("lists items with add, remove and move controls that respect the limits", () => {
    const steps = sectionOf(doc, "steps");
    let html = panel(doc, steps);
    expect(html).toContain(`${steps.items.length}/6`);
    expect(isDisabled(html, "Añadir Paso")).toBe(false);
    expect(isDisabled(html, "Subir Paso 1")).toBe(true);
    expect(isDisabled(html, "Bajar Paso 1")).toBe(false);
    expect(isDisabled(html, `Bajar Paso ${steps.items.length}`)).toBe(true);
    expect(isDisabled(html, "Eliminar Paso 1")).toBe(false);

    let full: Section = steps;
    while ((full as typeof steps).items.length < 6) full = addItem(full, ["items"], field("steps", "items"));
    html = panel(withSection(doc, full), full);
    expect(html).toContain("6/6");
    expect(isDisabled(html, "Añadir Paso")).toBe(true);
  });

  it("renders the plan's Destacado toggle as a labelled checkbox", () => {
    const productDoc = demoDocument("product", "Acme");
    const html = panel(productDoc, sectionOf(productDoc, "plans"), "product");
    const match = html.match(/<label[^>]*for="([^"]+)"[^>]*><input([^>]*)>Destacado<\/label>/);
    expect(match).not.toBeNull();
    expect(match![2]).toContain(`id="${match![1]}"`);
    expect(match![2]).toContain('type="checkbox"');
  });

  it("disables every control while editing is locked", () => {
    const html = panel(doc, sectionOf(doc, "steps"), "services", true);
    expect(html).not.toMatch(/<(input|textarea|select)(?![^>]*disabled="")[^>]*>/);
    expect(isDisabled(html, "Añadir Paso")).toBe(true);
  });
});

describe("field edits", () => {
  const doc = demoDocument("services", "Acme");
  const hero = sectionOf(doc, "hero");

  it("sets a field and dispatches the whole document with that section replaced", () => {
    const next = withSection(doc, setField(hero, ["title"], "Nuevo título"));
    expect(next.sections.map((s) => s.id)).toEqual(doc.sections.map((s) => s.id));
    expect(sectionOf(next, "hero").title).toBe("Nuevo título");
    expect(sectionOf(doc, "hero").title).toBe(hero.title);
    const faq = sectionOf(doc, "faq");
    const answer = setField(faq, ["items", 1, "answer"], "Sí.");
    expect((answer as typeof faq).items[1]!.answer).toBe("Sí.");
    expect((answer as typeof faq).items[0]).toBe(faq.items[0]);
  });

  it("dispatches only safe links and reports unsafe ones", () => {
    const anchors = ["hero", "faq"];
    const unsafe = editLink(hero, ["primaryCta"], { label: "Ir", href: "javascript:alert(1)" }, anchors);
    expect(unsafe).toEqual({ section: null, error: UNSAFE_LINK_MESSAGE });
    expect(editLink(hero, ["primaryCta"], { label: "Ir", href: "#missing" }, anchors).section).toBeNull();
    const safe = editLink(hero, ["primaryCta"], { label: "Ir", href: "#faq" }, anchors);
    expect(safe.error).toBeNull();
    expect((safe.section as typeof hero).primaryCta).toEqual({ label: "Ir", href: "#faq" });
    expect(editLink(hero, ["primaryCta"], { label: "Ir", href: "mailto:hola@acme.es" }, anchors).error).toBeNull();
  });

  it("requires a destination: an empty one is reported and never dispatched", () => {
    const anchors = ["hero", "faq"];
    expect(MISSING_LINK_MESSAGE).toBe("La dirección es obligatoria.");
    expect(linkError("", anchors)).toBe(MISSING_LINK_MESSAGE);
    expect(linkError("  ", anchors)).toBe(MISSING_LINK_MESSAGE);
    expect(linkError("javascript:x", anchors)).toBe(UNSAFE_LINK_MESSAGE);
    expect(linkError("#faq", anchors)).toBeNull();
    expect(editLink(hero, ["primaryCta"], { label: "Ir", href: "" }, anchors)).toEqual({ section: null, error: MISSING_LINK_MESSAGE });
  });

  it("keeps an invalid link draft only while the stored link is the one it was typed over", () => {
    const draft = { base: "#faq", value: "javascript:x" };
    expect(activeDraft(null, "#faq")).toBeNull();
    expect(activeDraft(draft, "#faq")).toBe("javascript:x");
    // Undo, or another item now at that place, changed the stored link: the draft no longer applies.
    expect(activeDraft(draft, "https://acme.es")).toBeNull();
  });

  it("clears optional fields to null or removes them, as the schema requires", () => {
    const cleared = clearField(hero, ["primaryCta"]);
    expect((cleared as typeof hero).primaryCta).toBeNull();
    expectValid(cleared);
    const cards = sectionOf(doc, "cards");
    const withLink = setField(cards, ["items", 0, "link"], { label: "Ver", href: "#faq" });
    const noLink = clearField(withLink, ["items", 0, "link"]);
    expect(Object.hasOwn((noLink as typeof cards).items[0]!, "link")).toBe(false);
    expectValid(noLink);
  });

  it("adds empty, schema-valid items up to maxItems", () => {
    const steps = sectionOf(doc, "steps");
    const added = addItem(steps, ["items"], field("steps", "items")) as typeof steps;
    expect(added.items.at(-1)).toEqual({ title: "", text: "" });
    expectValid(added);
    let full: Section = steps;
    while ((full as typeof steps).items.length < 6) full = addItem(full, ["items"], field("steps", "items"));
    expect(() => addItem(full, ["items"], field("steps", "items"))).toThrow();

    const productDoc = demoDocument("product", "Acme");
    const plans = sectionOf(productDoc, "plans");
    const plansField = field("plans", "items");
    expect(plans.items).toHaveLength(3);
    expect(() => addItem(plans, ["items"], plansField)).toThrow();
    const fewer = removeItem(plans, ["items"], 0) as typeof plans;
    const plan = (addItem(fewer, ["items"], plansField) as typeof plans).items.at(-1);
    expect(plan).toEqual({ name: "", price: "", features: [], cta: null, featured: false });

    const featureField = plansField.itemFields!.find((f) => f.key === "features")!;
    const withFeature = addItem(plans, ["items", 0, "features"], featureField) as typeof plans;
    expect(withFeature.items[0]!.features.at(-1)).toBe("");

    const cards = sectionOf(doc, "cards");
    const card = (addItem(cards, ["items"], field("cards", "items")) as typeof cards).items.at(-1);
    expect(card).toEqual({ title: "", text: "" });

    const header = sectionOf(doc, "header");
    const links = removeItem(header, ["links"], 0);
    const link = (addItem(links, ["links"], field("header", "links")) as typeof header).links.at(-1);
    expect(link).toEqual({ label: "Enlace", href: "#hero" });

    const galleryDoc = demoDocument("product", "Acme");
    const gallery = sectionOf(galleryDoc, "gallery");
    const image = (addItem(removeItem(gallery, ["items"], 0), ["items"], field("gallery", "items")) as typeof gallery).items.at(-1);
    expect(image).toEqual({ media: null, alt: "" });
  });

  it("sets desktop and mobile images immutably, keeping the alt text", () => {
    const campaign = demoDocument("campaign", "Acme");
    const before = structuredClone(campaign);
    const hero = sectionOf(campaign, "hero");
    const media = { source: "upload" as const, id: crypto.randomUUID(), variant: "16x9-0123456789abcd", widths: [640] };
    const crop = { x: 0, y: 0.1, width: 1, height: 0.8 };
    const desktop = setImage(campaign, hero.id, ["image"], { media, crop }, "desktop");
    expect(sectionOf(desktop, "hero").image).toEqual({ ...hero.image, media, crop });
    expect(campaign).toEqual(before);
    // Only the edited section is copied.
    expect(desktop.sections.filter((s, i) => s !== campaign.sections[i]).map((s) => s.type)).toEqual(["hero"]);

    const mobileMedia = { ...media, variant: "4x5-0123456789abcd" };
    const mobile = setImage(desktop, hero.id, ["image"], { media: mobileMedia }, "mobile");
    expect(sectionOf(mobile, "hero").image).toEqual({ ...hero.image, media, crop, mobileMedia, mobileCrop: null });
    const noMobile = setImage(mobile, hero.id, ["image"], { media: null }, "mobile");
    expect(sectionOf(noMobile, "hero").image).toMatchObject({ media, mobileMedia: null, mobileCrop: null });
    expect(sectionOf(mobile, "hero").image.mobileMedia).toEqual(mobileMedia);
    expectValid(sectionOf(noMobile, "hero"));

    // An absent optional image is created with an empty alt text.
    const services = demoDocument("services", "Acme");
    const cards = sectionOf(services, "cards");
    const bare = withSection(services, { ...cards, items: cards.items.map(({ title, text }) => ({ title, text })) });
    const card = setImage(bare, cards.id, ["items", 1, "image"], { media, crop: null }, "desktop");
    expect(sectionOf(card, "cards").items[1]!.image).toEqual({ media, crop: null, alt: "" });
    expectValid(sectionOf(card, "cards"));
    expect(() => setImage(services, crypto.randomUUID(), ["image"], { media }, "desktop")).toThrow();
  });

  it("removes and moves items", () => {
    const faq = sectionOf(doc, "faq");
    const [first, second] = faq.items;
    const moved = moveItem(faq, ["items"], 0, 1) as typeof faq;
    expect(moved.items.slice(0, 2)).toEqual([second, first]);
    expect(() => moveItem(faq, ["items"], 0, -1)).toThrow();
    expect(() => moveItem(faq, ["items"], faq.items.length - 1, 1)).toThrow();
    const removed = removeItem(faq, ["items"], 0) as typeof faq;
    expect(removed.items).toEqual(faq.items.slice(1));
  });
});

describe("design dialog", () => {
  const doc = demoDocument("services", "Acme");

  it("shows the three templates and the three palettes, marking the current ones", () => {
    const html = renderToStaticMarkup(
      <DesignDialog template="services" palette="natural_earth" document={doc} publicName="Acme" disabled={false} onPalette={noop} onTemplate={noop} onClose={noop} />,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('src="/web-render/demo/product/natural_earth"');
    expect(html).toContain('src="/web-render/demo/campaign/natural_earth"');
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>.*?Servicios profesionales/);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>.*?Producto premium/);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>.*?Tierra natural/);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>.*?Azul corporativo/);
    // Choosing a template never applies it directly.
    expect(html).not.toContain("Cambiar plantilla");
  });

  it("lists the sections lost from services to product and asks for confirmation", () => {
    const result = switchTemplate(doc, "services", "product", "Acme");
    const html = renderToStaticMarkup(
      <TemplateChangeConfirmation from="services" to="product" result={result} onCancel={noop} onConfirm={noop} />,
    );
    expect(html).toContain("Producto premium");
    for (const lost of ["Cifras de confianza", "Testimonios", "Formulario de contacto"]) expect(html).toContain(lost);
    expect(button(html, "Cambiar plantilla")).toBeDefined();
    expect(button(html, "Cancelar")).toBeDefined();
    expect(html).toContain("no podrás deshacer");
  });

  it("explains pruned links, in singular and plural", () => {
    const base = { document: doc, lost: [] as SectionType[] };
    expect(templateChangeNotes("services", { ...base, prunedLinks: 0 })).toEqual([]);
    expect(templateChangeNotes("services", { ...base, prunedLinks: 1 })).toContain(
      "Se quitará 1 enlace que apuntaba a una sección que no existirá.",
    );
    expect(templateChangeNotes("services", { ...base, prunedLinks: 3 })).toContain(
      "Se quitarán 3 enlaces que apuntaban a secciones que no existirán.",
    );
  });
});

describe("editor shell follow-ups", () => {
  it("ignores undo and redo shortcuts while a dialog is open", () => {
    const event = { key: "z", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: null };
    expect(historyShortcut({ ...event, dialogOpen: false })).toBe("undo");
    expect(historyShortcut({ ...event, dialogOpen: true })).toBeNull();
    expect(historyShortcut({ ...event, shiftKey: true, dialogOpen: true })).toBeNull();
  });

  it("names broken links with the template's section label", () => {
    const doc = demoDocument("services", "Acme");
    const cards = sectionOf(doc, "cards");
    const broken = { ...cards, items: cards.items.map((item, i) => (i === 0 ? { ...item, link: { label: "Ver", href: "#missing" } } : item)) };
    expect(checkSections("services", withSection(doc, broken))).toContain(
      'El enlace "#missing" de la sección "Servicios" no es válido o apunta a una sección que no existe.',
    );
  });
});
