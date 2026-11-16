import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Landing, TEMPLATE_RENDERERS } from "@/components/web/landing";
import { demoDocument } from "@/lib/web/demo-content";
import type { Section, WebDocument } from "@/lib/web/document";
import { demoMediaResolver } from "@/lib/web/media";
import { PALETTES, paletteCssVars, type PaletteKey } from "@/lib/web/palettes";
import { TEMPLATE_KEYS } from "@/lib/web/templates";

// next/font/google only works through the Next compiler, not under Vitest.
vi.mock("@/lib/web/fonts", () => ({
  interFont: { className: "inter", variable: "inter-var", style: { fontFamily: "Inter" } },
  bebasFont: { className: "bebas", variable: "bebas-var", style: { fontFamily: "Bebas Neue" } },
}));

const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound: () => notFound() }));

const HEX = /#[0-9a-f]{6}\b/i;

function render(doc: WebDocument, palette: PaletteKey = "corporate_blue") {
  return renderToStaticMarkup(
    <Landing
      document={doc}
      template="services"
      palette={palette}
      resolveMedia={demoMediaResolver}
      companyName="Tu empresa"
    />,
  );
}

function withSection<T extends Section["type"]>(
  doc: WebDocument,
  type: T,
  change: (section: Extract<Section, { type: T }>) => void,
): WebDocument {
  const section = doc.sections.find((s): s is Extract<Section, { type: T }> => s.type === type);
  if (!section) throw new Error(`missing ${type}`);
  change(section);
  return doc;
}

// React may hoist resource hints (image preloads) before the root, so find it by its data attribute.
function rootTag(html: string) {
  return html.match(/<div data-template[^>]*>/)?.[0] ?? "";
}

// Strip the root inline style: it is the only place palette HEX values may appear.
function withoutRootStyle(html: string) {
  const root = rootTag(html);
  return html.replace(root, root.replace(/ style="[^"]*"/, ""));
}

describe("Landing (services)", () => {
  it("renders the services demo with exactly one h1", () => {
    const html = render(demoDocument("services", "Tu empresa"));
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain("Tu empresa: soluciones a medida para tu negocio");
    expect(html).toContain('src="/web-demo/services-hero.svg"');
    for (const id of ["header", "hero", "cards", "steps", "stats", "testimonials", "faq", "form", "footer"]) {
      expect(html).toContain(`id="${id}"`);
    }
  });

  it("escapes text", () => {
    const doc = withSection(demoDocument("services", "Tu empresa"), "hero", (s) => {
      s.title = "<b>x</b>";
    });
    const html = render(doc);
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain("<b>x</b>");
  });

  it("drops unsafe links", () => {
    const doc = withSection(demoDocument("services", "Tu empresa"), "header", (s) => {
      s.cta = { label: "Trampa", href: "javascript:alert(1)" };
      s.links = [{ label: "Externo", href: "https://example.com" }];
    });
    const html = render(doc);
    expect(html).not.toContain("javascript:");
    expect(html).toMatch(/<span[^>]*>Trampa<\/span>/);
    expect(html).toMatch(/<a [^>]*href="https:\/\/example.com"[^>]*rel="noopener noreferrer"/);
  });

  it("skips hidden sections", () => {
    let doc = withSection(demoDocument("services", "Tu empresa"), "testimonials", (s) => {
      s.hidden = true;
    });
    doc = withSection(doc, "faq", (s) => {
      s.hidden = true;
    });
    const html = render(doc);
    expect(html).not.toContain('id="testimonials"');
    expect(html).not.toContain("Lo que dicen nuestros clientes");
    // Links to a hidden section lose their href.
    expect(html).not.toContain('href="#faq"');
  });

  it("anchors duplicated sections as type-n", () => {
    const doc = demoDocument("services", "Tu empresa");
    const cards = doc.sections.find((s) => s.type === "cards")!;
    doc.sections.splice(3, 0, { ...structuredClone(cards), id: crypto.randomUUID() });
    const html = render(doc);
    expect(html).toContain('id="cards"');
    expect(html).toContain('id="cards-2"');
  });

  it("renders the contact form fields disabled", () => {
    const html = render(demoDocument("services", "Tu empresa"));
    const form = html.slice(html.indexOf('id="form"'), html.indexOf('id="footer"'));
    for (const label of ["Nombre", "Apellidos", "Email", "Teléfono (opcional)", "Empresa (opcional)", "Mensaje"]) {
      expect(form).toContain(`>${label}</label>`);
    }
    expect(form).toContain('type="checkbox"');
    expect(form).toContain("Tu empresa");
    expect(form).toMatch(/<fieldset[^>]*disabled/);
  });

  it("uses only palette variables", () => {
    for (const key of Object.keys(PALETTES) as PaletteKey[]) {
      expect(withoutRootStyle(render(demoDocument("services", "Tu empresa"), key))).not.toMatch(HEX);
    }
    const dir = join(process.cwd(), "components/web/templates/services");
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(HEX);
    }
  });

  it("sets data-palette and the 11 css variables", () => {
    const html = render(demoDocument("services", "Tu empresa"), "natural_earth");
    const root = rootTag(html);
    expect(root).toContain('data-template="services"');
    expect(root).toContain('data-palette="natural_earth"');
    expect(root).toContain("inter-var");
    const vars = Object.entries(paletteCssVars(PALETTES.natural_earth));
    expect(vars).toHaveLength(11);
    for (const [name, value] of vars) expect(root).toContain(`${name}:${value}`);
  });
});

describe("demoMediaResolver", () => {
  it("maps demo refs to bundled files and nothing else", () => {
    expect(demoMediaResolver({ source: "demo", key: "services-hero" }, "desktop")).toBe("/web-demo/services-hero.svg");
    expect(demoMediaResolver({ source: "upload", id: crypto.randomUUID() }, "mobile")).toBeNull();
    expect(demoMediaResolver(null, "desktop")).toBeNull();
  });
});

describe("demo route", () => {
  async function page(template: string, palette: string) {
    const { default: DemoPage } = await import("@/app/web-render/demo/[template]/[palette]/page");
    return DemoPage({ params: Promise.resolve({ template, palette }) });
  }

  it("renders a registered template", async () => {
    const html = renderToStaticMarkup(await page("services", "creative_pulse"));
    expect(html).toContain('data-palette="creative_pulse"');
  });

  it("returns notFound for unknown keys and unregistered templates", async () => {
    await expect(page("nope", "corporate_blue")).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(page("services", "nope")).rejects.toThrow("NEXT_NOT_FOUND");
    for (const key of TEMPLATE_KEYS.filter((k) => !TEMPLATE_RENDERERS[k])) {
      await expect(page(key, "corporate_blue")).rejects.toThrow("NEXT_NOT_FOUND");
    }
  });
});
