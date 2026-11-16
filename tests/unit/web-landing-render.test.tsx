import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import defaultColors from "tailwindcss/colors";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Landing, TEMPLATE_RENDERERS } from "@/components/web/landing";
import { demoDocument } from "@/lib/web/demo-content";
import type { Section, WebDocument } from "@/lib/web/document";
import { demoMediaResolver } from "@/lib/web/media";
import { PALETTES, paletteCssVars, type PaletteKey } from "@/lib/web/palettes";
import { TEMPLATE_KEYS, type TemplateKey } from "@/lib/web/templates";
import tailwindConfig from "@/tailwind.config";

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

function render(doc: WebDocument, palette: PaletteKey = "corporate_blue", template: TemplateKey = "services") {
  return renderToStaticMarkup(
    <Landing
      document={doc}
      template={template}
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
    // Plain text: no button classes on something that is not a link.
    expect(html).toContain("<span>Trampa</span>");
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
    // The "not available yet" note describes the disabled controls, not the form landmark.
    expect(form).toMatch(/<fieldset[^>]*aria-describedby="form-note"/);
    expect(form).not.toMatch(/<form[^>]*aria-describedby/);
    expect(form).toContain('id="form-note"');
  });

  it("uses only palette variables", () => {
    for (const key of Object.keys(PALETTES) as PaletteKey[]) {
      expect(withoutRootStyle(render(demoDocument("services", "Tu empresa"), key))).not.toMatch(HEX);
    }
  });

  it("draws a self-contained focus ring from --web-focus", () => {
    const root = rootTag(render(demoDocument("services", "Tu empresa")));
    for (const cls of [
      "[--web-focus:var(--web-primary)]",
      "[&amp;_:focus-visible]:outline",
      "[&amp;_:focus-visible]:outline-2",
      "[&amp;_:focus-visible]:outline-offset-2",
      "[&amp;_:focus-visible]:outline-[var(--web-focus)]",
    ]) {
      expect(root.split(/[\s"]/), cls).toContain(cls);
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

describe("Landing (product)", () => {
  it("renders the product demo with one h1", () => {
    const html = render(demoDocument("product", "Tu empresa"), "corporate_blue", "product");
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain("Tu empresa. Diseñado para durar.");
    expect(html).toContain('src="/web-demo/product-hero.svg"');
    expect(html).toContain('loading="eager"');
    for (const id of ["header", "hero", "value", "cards", "gallery", "steps", "plans", "faq", "cta", "footer"]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html.match(/<main[\s>]/g)).toHaveLength(1);
    expect(html).toContain('href="mailto:info@example.com"');
    expect(rootTag(html)).toContain("font-[family-name:system-ui,var(--web-font-sans),sans-serif]");
  });

  it("product sources contain no hex literals", () => {
    for (const key of Object.keys(PALETTES) as PaletteKey[]) {
      const html = render(demoDocument("product", "Tu empresa"), key, "product");
      expect(withoutRootStyle(html)).not.toMatch(HEX);
    }
    const files = sourceFiles(join(process.cwd(), "components/web/templates/product"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(HEX);
  });

  it("plans section can be absent", () => {
    const doc = demoDocument("product", "Tu empresa");
    doc.sections = doc.sections.filter((s) => s.type !== "plans");
    const html = render(doc, "corporate_blue", "product");
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).not.toContain('id="plans"');
    expect(html).not.toContain("Elige tu plan");
    expect(html).not.toContain('href="#plans"');
    expect(html).toContain('id="faq"');
  });

  it("marks the featured plan with text, not colour alone", () => {
    const html = render(demoDocument("product", "Tu empresa"), "corporate_blue", "product");
    const plans = html.slice(html.indexOf('id="plans"'), html.indexOf('id="faq"'));
    expect(plans.match(/Recomendado/g)).toHaveLength(1);
    expect(plans).toContain("Profesional");
  });

  it("never stacks two tiles of the same tone", () => {
    const doc = demoDocument("product", "Tu empresa");
    // Move the final CTA (dark) right after the value tile (dark).
    const cta = doc.sections.find((s) => s.type === "cta")!;
    doc.sections = doc.sections.filter((s) => s !== cta);
    doc.sections.splice(3, 0, cta);
    const html = render(doc, "corporate_blue", "product");
    const tones = [...html.matchAll(/data-tone="([a-z]+)"/g)].map((m) => m[1]);
    expect(tones).toHaveLength(doc.sections.length - 1); // every section but the header
    for (let i = 1; i < tones.length; i++) expect(tones[i], `tile ${i}`).not.toBe(tones[i - 1]);
  });
});

describe("shared site header", () => {
  it.each(["services", "product"] as const)("%s renders the shared header markup", (template) => {
    const html = render(demoDocument(template, "Tu empresa"), "corporate_blue", template);
    const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
    const doc = demoDocument(template, "Tu empresa");
    const section = doc.sections.find((s) => s.type === "header");
    if (section?.type !== "header" || !section.cta) throw new Error("demo header with CTA expected");
    expect(header).toContain(">Tu empresa</span>");
    // Desktop nav and mobile panel each list every link and the CTA.
    expect(header.match(/<nav aria-label="Principal"/g)).toHaveLength(2);
    for (const link of section.links) {
      expect(header.match(new RegExp(`<a href="${link.href}"[^>]*>${link.label}</a>`, "g"))).toHaveLength(2);
    }
    expect(header.match(new RegExp(`<a href="${section.cta.href}"[^>]*>${section.cta.label}</a>`, "g"))).toHaveLength(2);
    expect(header).toMatch(/<details class="group md:hidden"><summary[^>]*>.*>Menú<\/span>.*>Cerrar<\/span><\/summary>/);
  });
});

// Every source file under a directory, recursively.
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

// The one colour literal allowed in components/web: the product image shadow from the product reference.
const PRODUCT_IMAGE_SHADOW_LINE = 'export const PRODUCT_IMAGE_SHADOW = "0 5px 30px rgb(0 0 0 / 0.22)";';

const COLOR_NAMES = [...Object.keys(defaultColors), ...Object.keys(tailwindConfig.theme?.extend?.colors ?? {})].filter(
  (name) => /^[a-z]+$/.test(name) && !["inherit", "current", "transparent"].includes(name),
);
const COLOR_UTILITY = new RegExp(
  // Not preceded by "-" or a word character, so CSS variable names like --web-text-muted are not utilities.
  `(?<![\\w-])(?:text|bg|border(?:-[xytrbl])?|ring|ring-offset|outline|fill|stroke|from|via|to|divide|placeholder|decoration|accent|caret|shadow)-(?:${COLOR_NAMES.join("|")})(?:-\\d{2,3})?\\b`,
);

describe("web component sources", () => {
  const files = sourceFiles(join(process.cwd(), "components/web"));

  it("contain no hard-coded colours", () => {
    expect(files.length).toBeGreaterThan(10);
    let allowed = 0;
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      allowed += source.split(PRODUCT_IMAGE_SHADOW_LINE).length - 1;
      const code = source.replace(PRODUCT_IMAGE_SHADOW_LINE, "");
      expect(code, file).not.toMatch(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/i);
      expect(code, file).not.toMatch(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i);
      expect(code, file).not.toMatch(COLOR_UTILITY);
    }
    expect(allowed).toBe(1);
  });

  it("catches the colour patterns it is meant to ban", () => {
    for (const bad of ["text-white", "hover:bg-black", "bg-gray-100", "border-slate-200", "ring-brand-500"]) {
      expect(bad).toMatch(COLOR_UTILITY);
    }
    for (const ok of ["text-[var(--web-text-muted)]", "bg-[var(--web-surface)]", "border-b", "text-[16px]", "bg-transparent"]) {
      expect(ok).not.toMatch(COLOR_UTILITY);
    }
  });
});

describe("web fonts", () => {
  it("does not preload the campaign display font on every page", () => {
    const source = readFileSync(join(process.cwd(), "lib/web/fonts.ts"), "utf8");
    const bebas = source.slice(source.indexOf("Bebas_Neue({"));
    expect(bebas.slice(0, bebas.indexOf("});"))).toContain("preload: false");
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
