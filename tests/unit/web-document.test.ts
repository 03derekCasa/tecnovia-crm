import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { demoDocument } from "@/lib/web/demo-content";
import {
  DEMO_MEDIA_KEYS,
  isSafeHref,
  sectionAnchors,
  webDocumentSchema,
  type Section,
  type WebDocument,
} from "@/lib/web/document";
import { variantKey } from "@/lib/web/media/variants";
import { slugSchema, slugify } from "@/lib/web/slug";
import { checkSections, TEMPLATE_KEYS, TEMPLATES } from "@/lib/web/templates";

function parse(doc: unknown): WebDocument {
  return webDocumentSchema.parse(doc);
}

function withSections(doc: WebDocument, sections: Section[]): WebDocument {
  return { ...doc, sections };
}

describe("web document", () => {
  it("demo documents validate for every template", () => {
    expect(TEMPLATE_KEYS).toEqual(["services", "product", "campaign"]);
    for (const key of TEMPLATE_KEYS) {
      const doc = demoDocument(key, "Tu empresa");
      const parsed = webDocumentSchema.safeParse(doc);
      expect(parsed.success, `${key}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
      expect(checkSections(key, doc)).toEqual([]);
      expect(doc.sections.map((s) => s.type)).toEqual(TEMPLATES[key].sections.map((r) => r.type));
    }
  });

  it("uses the public name in the hero title and header brand", () => {
    const doc = demoDocument("services", "Acme Norte");
    const header = doc.sections.find((s) => s.type === "header");
    const hero = doc.sections.find((s) => s.type === "hero");
    expect(header?.type === "header" && header.brand).toBe("Acme Norte");
    expect(hero?.type === "hero" && hero.title).toContain("Acme Norte");
  });

  it("generates fresh section ids on every call", () => {
    const a = demoDocument("product", "Tu empresa").sections.map((s) => s.id);
    const b = demoDocument("product", "Tu empresa").sections.map((s) => s.id);
    expect(new Set(a).size).toBe(a.length);
    expect(a.some((id) => b.includes(id))).toBe(false);
  });

  it("every demo media key has a bundled SVG", () => {
    for (const key of DEMO_MEDIA_KEYS) {
      expect(existsSync(join(process.cwd(), "public", "web-demo", `${key}.svg`)), key).toBe(true);
    }
  });

  it("template labels match the spec", () => {
    expect(TEMPLATES.services.label).toBe("Servicios profesionales");
    expect(TEMPLATES.product.label).toBe("Producto premium");
    expect(TEMPLATES.campaign.label).toBe("Campaña dinámica");
    const plans = TEMPLATES.product.sections.find((r) => r.type === "plans");
    expect(plans?.required).toBe(false);
    for (const key of TEMPLATE_KEYS) {
      for (const type of ["header", "hero", "footer"] as const) {
        const rule = TEMPLATES[key].sections.find((r) => r.type === type);
        expect(rule).toMatchObject({ required: true, single: true, movable: false });
      }
    }
  });

  it("rejects a section type the template does not allow", () => {
    const services = demoDocument("services", "Tu empresa");
    const gallery = demoDocument("product", "Tu empresa").sections.find((s) => s.type === "gallery")!;
    const sections = [...services.sections];
    sections.splice(3, 0, gallery);
    const issues = checkSections("services", withSections(services, sections));
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.join(" ")).toMatch(/Galería/);
  });

  it("rejects a document without hero", () => {
    const doc = demoDocument("campaign", "Tu empresa");
    const issues = checkSections(
      "campaign",
      withSections(doc, doc.sections.filter((s) => s.type !== "hero")),
    );
    expect(issues.join(" ")).toMatch(/Portada/);
  });

  it("rejects two forms", () => {
    const doc = demoDocument("services", "Tu empresa");
    const form = doc.sections.find((s) => s.type === "form")!;
    const sections = [...doc.sections];
    sections.splice(sections.length - 1, 0, { ...form, id: crypto.randomUUID() });
    const issues = checkSections("services", withSections(doc, sections));
    expect(issues.join(" ")).toMatch(/Solo puede haber una sección/);
  });

  it("rejects fixed sections out of place", () => {
    const doc = demoDocument("services", "Tu empresa");
    const [header, hero, ...rest] = doc.sections;
    const swapped = [hero!, header!, ...rest];
    const issues = checkSections("services", withSections(doc, swapped));
    expect(issues).toContain('La sección "Cabecera" está fuera de su posición fija.');
    expect(issues).toContain('La sección "Portada" está fuera de su posición fija.');
  });

  it("rejects a non-duplicable section that appears twice", () => {
    const doc = demoDocument("product", "Tu empresa");
    const value = doc.sections.find((s) => s.type === "value")!;
    const sections = [...doc.sections];
    sections.splice(3, 0, { ...value, id: crypto.randomUUID() });
    expect(checkSections("product", withSections(doc, sections))).toContain(
      'Solo puede haber una sección "Propuesta de valor".',
    );
  });

  it("allows a duplicable section to appear twice", () => {
    const doc = demoDocument("services", "Tu empresa");
    const cards = doc.sections.find((s) => s.type === "cards")!;
    const sections = [...doc.sections];
    sections.splice(3, 0, { ...cards, id: crypto.randomUUID() });
    expect(checkSections("services", withSections(doc, sections))).toEqual([]);
  });

  it("rejects duplicate section ids", () => {
    const doc = demoDocument("services", "Tu empresa");
    const cards = doc.sections.find((s) => s.type === "cards")!;
    const sections = [...doc.sections];
    sections.splice(3, 0, { ...cards });
    const parsed = webDocumentSchema.safeParse(withSections(doc, sections));
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((i) => i.message)).toContain("Hay secciones con el mismo identificador.");
  });

  it("demo documents validate with a long public name", () => {
    for (const key of TEMPLATE_KEYS) {
      const doc = demoDocument(key, "a".repeat(80));
      const parsed = webDocumentSchema.safeParse(doc);
      expect(parsed.success, `${key}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
      expect(checkSections(key, doc)).toEqual([]);
    }
  });

  it("rejects links to anchors that do not exist", () => {
    const doc = demoDocument("services", "Tu empresa");
    const sections = doc.sections.map((s) =>
      s.type === "header" ? { ...s, cta: { label: "Ir", href: "#missing" } } : s,
    );
    expect(checkSections("services", withSections(doc, sections)).join(" ")).toMatch(/#missing/);
  });

  it("keeps HTML-looking content as plain text", () => {
    const doc = demoDocument("services", "Tu empresa");
    const sections = doc.sections.map((s) => (s.type === "hero" ? { ...s, title: "<b>x</b>" } : s));
    const parsed = parse(withSections(doc, sections));
    const hero = parsed.sections.find((s) => s.type === "hero");
    expect(hero?.type === "hero" && hero.title).toBe("<b>x</b>");
  });

  it("rejects unsafe hrefs in the schema", () => {
    const doc = demoDocument("services", "Tu empresa");
    const sections = doc.sections.map((s) =>
      s.type === "header" ? { ...s, cta: { label: "Ir", href: "javascript:alert(1)" } } : s,
    );
    expect(webDocumentSchema.safeParse(withSections(doc, sections)).success).toBe(false);
  });

  it("text over max length is rejected", () => {
    const doc = demoDocument("services", "Tu empresa");
    const sections = doc.sections.map((s) =>
      s.type === "hero" ? { ...s, title: "a".repeat(121) } : s,
    );
    expect(webDocumentSchema.safeParse(withSections(doc, sections)).success).toBe(false);
    const eyebrow = doc.sections.map((s) => (s.type === "hero" ? { ...s, eyebrow: "a".repeat(41) } : s));
    expect(webDocumentSchema.safeParse(withSections(doc, eyebrow)).success).toBe(false);
  });

  it("trims strings", () => {
    const doc = demoDocument("services", "Tu empresa");
    const sections = doc.sections.map((s) => (s.type === "hero" ? { ...s, title: "  Hola  " } : s));
    const hero = parse(withSections(doc, sections)).sections.find((s) => s.type === "hero");
    expect(hero?.type === "hero" && hero.title).toBe("Hola");
  });
});

describe("media references", () => {
  const upload = (variant = variantKey("4x3", null)) => ({
    source: "upload",
    id: crypto.randomUUID(),
    variant,
    widths: [640, 1280],
  });
  const crop = { x: 0.1, y: 0.2, width: 0.5, height: 0.6 };
  const withHeroImage = (image: object) => {
    const doc = demoDocument("services", "Tu empresa");
    return { ...doc, sections: doc.sections.map((s) => (s.type === "hero" ? { ...s, image } : s)) };
  };
  const heroImageValid = (image: object) => webDocumentSchema.safeParse(withHeroImage(image)).success;

  it("accepts upload refs with a variant key, crops and a mobile image", () => {
    const image = {
      media: upload(variantKey("16x9", crop)),
      alt: "Foto",
      crop,
      mobileMedia: upload(variantKey("4x5", null)),
      mobileCrop: null,
    };
    const hero = parse(withHeroImage(image)).sections.find((s) => s.type === "hero");
    expect(hero?.type === "hero" && hero.image).toEqual(image);
    for (const ratio of ["4x3", "16x9", "1x1", "4x5", "1.91x1"] as const) {
      expect(heroImageValid({ media: upload(variantKey(ratio, crop)), alt: "" }), ratio).toBe(true);
    }
  });

  it("rejects upload refs without a well-formed variant", () => {
    const id = crypto.randomUUID();
    expect(heroImageValid({ media: { source: "upload", id, widths: [640] }, alt: "" })).toBe(false);
    for (const variant of ["", "4x3", "4x3-", "9x9-0123456789abcd", "4x3-../../secret", "4x3-0123456789ABCD", " 4x3-0123456789abcd"]) {
      expect(heroImageValid({ media: { source: "upload", id, variant, widths: [640] }, alt: "" }), variant).toBe(false);
    }
    expect(heroImageValid({ media: { source: "upload", id: "not-a-uuid", variant: variantKey("4x3", null), widths: [640] }, alt: "" })).toBe(
      false,
    );
  });

  it("requires 1 to 6 ascending, unique, positive integer widths on upload refs", () => {
    const withWidths = (widths: unknown) => heroImageValid({ media: { ...upload(), widths }, alt: "" });
    expect(withWidths([640])).toBe(true);
    expect(withWidths([192, 512, 640, 1280, 1920, 2560])).toBe(true);
    for (const widths of [undefined, [], [1280, 640], [640, 640], [0], [-640], [640.5], [1, 2, 3, 4, 5, 6, 7], ["640"]]) {
      expect(withWidths(widths), JSON.stringify(widths)).toBe(false);
    }
  });

  it("rejects URLs and Base64 strings as media", () => {
    for (const media of [
      "https://example.com/a.webp",
      "/web-demo/services-hero.svg",
      "data:image/png;base64,iVBORw0KGgo=",
      { source: "url", url: "https://example.com/a.webp" },
      { source: "upload", id: crypto.randomUUID(), variant: "data:image/png;base64,iVBORw0KGgo=", widths: [640] },
    ]) {
      expect(heroImageValid({ media, alt: "" }), JSON.stringify(media)).toBe(false);
    }
  });

  it("bounds crops to the source image", () => {
    const valid = (c: object) => heroImageValid({ media: upload(), alt: "", crop: c });
    expect(valid(crop)).toBe(true);
    expect(valid({ x: 0, y: 0, width: 1, height: 1 })).toBe(true);
    // Float rounding of a crop that touches the edge.
    expect(valid({ x: 0.7, y: 0.1, width: 0.30000000000000004, height: 0.9 })).toBe(true);
    for (const bad of [
      { ...crop, x: -0.1 },
      { ...crop, x: 1, width: 0.1 },
      { ...crop, y: -0.01 },
      { ...crop, width: 0 },
      { ...crop, height: -0.5 },
      { ...crop, width: 1.1, x: 0 },
      { ...crop, x: 0.6, width: 0.5 },
      { ...crop, y: 0.5, height: 0.6 },
      { ...crop, x: Number.NaN },
      { ...crop, width: Number.POSITIVE_INFINITY },
      { ...crop, x: "0.1" },
      { x: 0, y: 0, width: 1 },
    ]) {
      expect(valid(bad), JSON.stringify(bad)).toBe(false);
      expect(heroImageValid({ media: upload(), alt: "", mobileCrop: bad }), `mobile ${JSON.stringify(bad)}`).toBe(false);
    }
  });

  it("stores the social image and favicon with their crop", () => {
    const doc = demoDocument("services", "Tu empresa");
    const meta = {
      ...doc.meta,
      ogImage: { media: upload(variantKey("1.91x1", crop)), crop },
      favicon: { media: null, crop: null },
    };
    expect(parse({ ...doc, meta }).meta).toEqual(meta);
    // Without a crop the image parses to the same shape, with a null crop.
    const bare = parse({ ...doc, meta: { ...meta, ogImage: { media: meta.ogImage.media } } });
    expect(bare.meta.ogImage).toEqual({ media: meta.ogImage.media, crop: null });
    expect(webDocumentSchema.safeParse({ ...doc, meta: { ...meta, ogImage: { media: "https://x.es/a.png" } } }).success).toBe(
      false,
    );
    expect(webDocumentSchema.safeParse({ ...doc, meta: { ...meta, favicon: { media: null, crop: { ...crop, x: 2 } } } }).success).toBe(
      false,
    );
  });

  it("still parses documents stored before uploads existed (phases 1-3)", () => {
    // A phase-3 draft as stored: demo refs (with a mobile one in the campaign hero) and bare null meta images.
    for (const template of TEMPLATE_KEYS) {
      const doc = demoDocument(template, "Tu empresa");
      const stored = JSON.parse(JSON.stringify({ ...doc, meta: { ...doc.meta, ogImage: null, favicon: null } }));
      const parsed = webDocumentSchema.safeParse(stored);
      expect(parsed.success, `${template}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
      expect(parsed.data?.meta.ogImage).toEqual({ media: null, crop: null });
      expect(parsed.data?.meta.favicon).toEqual({ media: null, crop: null });
      expect(parsed.data?.sections).toEqual(doc.sections);
    }
    // A bare media reference in the old meta shape is wrapped too.
    const doc = demoDocument("campaign", "Tu empresa");
    const ref = { source: "demo", key: "campaign-hero" };
    const parsed = parse({ ...doc, meta: { ...doc.meta, ogImage: ref, favicon: null } });
    expect(parsed.meta.ogImage).toEqual({ media: ref, crop: null });
    expect(parsed.meta.favicon).toEqual({ media: null, crop: null });
  });
});

describe("isSafeHref", () => {
  it("accepts allowed schemes and existing anchors", () => {
    const anchors = ["faq"];
    expect(isSafeHref("https://a.es", anchors)).toBe(true);
    expect(isSafeHref("mailto:a@b.es", anchors)).toBe(true);
    expect(isSafeHref("tel:+34600000000", anchors)).toBe(true);
    expect(isSafeHref("#faq", anchors)).toBe(true);
  });

  it("rejects dangerous or broken hrefs", () => {
    const anchors = ["faq"];
    expect(isSafeHref("javascript:alert(1)", anchors)).toBe(false);
    expect(isSafeHref("JavaScript:alert(1)", anchors)).toBe(false);
    expect(isSafeHref("data:text/html,x", anchors)).toBe(false);
    expect(isSafeHref("//evil.com", anchors)).toBe(false);
    expect(isSafeHref("#missing", anchors)).toBe(false);
    expect(isSafeHref("", anchors)).toBe(false);
  });
});

describe("sectionAnchors", () => {
  it("uses the section type and type-n for duplicates, skipping hidden sections", () => {
    const doc = demoDocument("services", "Tu empresa");
    const cards = doc.sections.find((s) => s.type === "cards")!;
    const copy = { ...cards, id: crypto.randomUUID() };
    const hiddenFaq = { ...doc.sections.find((s) => s.type === "faq")!, hidden: true };
    const anchors = sectionAnchors([cards, copy, hiddenFaq]);
    expect(anchors).toEqual({ [cards.id]: "cards", [copy.id]: "cards-2" });
  });
});

describe("slug", () => {
  it("slugify strips accents, lowercases and hyphenates", () => {
    expect(slugify("Campaña de Verano 2026!")).toBe("campana-de-verano-2026");
    expect(slugify("  --Hola   Mundo--  ")).toBe("hola-mundo");
    expect(slugify("a".repeat(80)).length).toBe(60);
    expect(slugify(`${"a".repeat(59)} b`)).toBe("a".repeat(59));
  });

  it("slugSchema follows the SQL rule and rejects reserved words", () => {
    expect(slugSchema.safeParse("campana-de-verano-2026").success).toBe(true);
    for (const bad of ["preview", "admin", "api", "login", "new", "ab", "a".repeat(61), "-abc", "abc-", "a--b", "Abc"]) {
      expect(slugSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});
