import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import defaultColors from "tailwindcss/colors";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Landing, TEMPLATE_RENDERERS } from "@/components/web/landing";
import { demoDocument } from "@/lib/web/demo-content";
import type { MediaRef, Section, WebDocument } from "@/lib/web/document";
import { demoMediaResolver, type MediaResolver } from "@/lib/web/media/resolver";
import { PALETTES, paletteCssVars, type PaletteKey } from "@/lib/web/palettes";
import { TEMPLATE_KEYS, type TemplateKey } from "@/lib/web/templates";
import type { LeadFormMode } from "@/components/web/templates/shared/types";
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

function render(
  doc: WebDocument,
  palette: PaletteKey = "corporate_blue",
  template: TemplateKey = "services",
  resolveMedia: MediaResolver = demoMediaResolver,
  form?: LeadFormMode,
) {
  return renderToStaticMarkup(
    <Landing
      document={doc}
      template={template}
      palette={palette}
      resolveMedia={resolveMedia}
      companyName="Tu empresa"
      form={form}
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

describe("Landing company name", () => {
  it("falls back to neutral wording in the consent text when the name is empty", () => {
    const html = renderToStaticMarkup(
      <Landing
        document={demoDocument("services", "Tu empresa")}
        template="services"
        palette="corporate_blue"
        resolveMedia={demoMediaResolver}
        companyName={null}
      />,
    );
    expect(html).toContain("Acepto que la empresa trate mis datos");
  });
});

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
    expect(form).toContain("El envío del formulario todavía no está disponible.");
    expect(form).not.toContain('required=""');
    expect(form).not.toContain('name="website"');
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

describe("Landing (campaign)", () => {
  const campaignHtml = (doc = demoDocument("campaign", "Tu empresa"), palette: PaletteKey = "corporate_blue") =>
    render(doc, palette, "campaign");

  it("renders the campaign demo with one h1", () => {
    const html = campaignHtml();
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain("Tu empresa en movimiento");
    expect(html.match(/<main[\s>]/g)).toHaveLength(1);
    for (const id of ["header", "hero", "value", "cards", "gallery", "schedule", "testimonials", "form", "faq", "footer"]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(rootTag(html)).toContain("bebas-var");
    // Display tier: Bebas Neue 48/64/96 px at line-height 0.9, uppercase, and only on the h1.
    const h1 = html.match(/<h1 class="([^"]*)"/)?.[1]?.split(" ") ?? [];
    for (const cls of [
      "font-[family-name:var(--web-font-display)]",
      "text-[48px]",
      "md:text-[64px]",
      "lg:text-[96px]",
      "leading-[0.9]",
      "uppercase",
    ]) {
      expect(h1, cls).toContain(cls);
    }
    expect(html.match(/\buppercase\b/g)).toHaveLength(1);
    expect(html.match(/var\(--web-font-display\)/g)).toHaveLength(1);
  });

  it("puts the headline on a solid primaryStrong band, never straight on the photo", () => {
    const html = campaignHtml();
    const hero = html.slice(html.indexOf('id="hero"'), html.indexOf('id="value"'));
    const band = hero.match(/<div class="([^"]*)"[^>]*>(?:(?!<div).)*<h1/)?.[1]?.split(" ") ?? [];
    expect(band).toContain("bg-[var(--web-primary-strong)]");
    expect(band).toContain("text-[var(--web-on-primary)]");
    expect(band).toContain("[--web-focus:var(--web-on-primary)]");
    expect(hero).not.toMatch(/gradient/);
    // On-image CTA: surface pill with a text label; the secondary one is an onPrimary outline.
    expect(hero).toMatch(/<a href="#form" class="[^"]*bg-\[var\(--web-surface\)\][^"]*text-\[var\(--web-text\)\]/);
    expect(hero).toMatch(/<a href="#schedule" class="[^"]*border-\[var\(--web-on-primary\)\]/);
  });

  it("uses a picture element with a mobile source when mobileMedia is set", () => {
    const html = campaignHtml();
    const hero = html.slice(html.indexOf('id="hero"'), html.indexOf('id="value"'));
    expect(hero).toContain(
      '<picture><source media="(max-width: 767px)" srcSet="/web-demo/campaign-hero-mobile.svg"/><img src="/web-demo/campaign-hero.svg"',
    );
    expect(hero).toContain('loading="eager"');
    const doc = withSection(demoDocument("campaign", "Tu empresa"), "hero", (s) => {
      s.image.mobileMedia = null;
    });
    const plain = campaignHtml(doc);
    expect(plain.slice(plain.indexOf('id="hero"'), plain.indexOf('id="value"'))).not.toContain("<picture>");
  });

  it("campaign sources contain no hex literals", () => {
    for (const key of Object.keys(PALETTES) as PaletteKey[]) {
      expect(withoutRootStyle(campaignHtml(undefined, key))).not.toMatch(HEX);
    }
    const files = sourceFiles(join(process.cwd(), "components/web/templates/campaign"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(readFileSync(file, "utf8"), file).not.toMatch(HEX);
  });

  it("keeps cards flat and zero-radius", () => {
    const html = campaignHtml();
    const cards = html.slice(html.indexOf('id="cards"'), html.indexOf('id="gallery"'));
    expect(cards).toContain('src="/web-demo/campaign-tile-1.svg"');
    expect(cards).not.toMatch(/rounded-|shadow-/);
  });

  it("mixes one full-width gallery tile with a 2-up row", () => {
    const doc = demoDocument("campaign", "Tu empresa");
    const html = campaignHtml(doc);
    const gallery = html.slice(html.indexOf('id="gallery"'), html.indexOf('id="schedule"'));
    const tiles = [...gallery.matchAll(/<li class="([^"]*)"/g)].map((m) => (m[1] ?? "").split(" "));
    expect(tiles).toHaveLength(3);
    expect(tiles.map((t) => t.includes("md:col-span-2"))).toEqual([true, false, false]);
    // A half tile left alone at the end takes the full width.
    const two = withSection(demoDocument("campaign", "Tu empresa"), "gallery", (s) => {
      s.items = s.items.slice(0, 2);
    });
    const html2 = campaignHtml(two);
    const gallery2 = html2.slice(html2.indexOf('id="gallery"'), html2.indexOf('id="schedule"'));
    const tiles2 = [...gallery2.matchAll(/<li class="([^"]*)"/g)].map((m) => (m[1] ?? "").split(" "));
    expect(tiles2.map((t) => t.includes("md:col-span-2"))).toEqual([true, true]);
  });

  it("skips gallery tiles that cannot be shown and lays out the rest", () => {
    const doc = withSection(demoDocument("campaign", "Tu empresa"), "gallery", (s) => {
      s.items = s.items.slice(0, 2);
      s.items[0]!.media = { source: "upload", id: crypto.randomUUID(), variant: "4x5-0123456789abcd", widths: [640] };
    });
    const html = campaignHtml(doc);
    const gallery = html.slice(html.indexOf('id="gallery"'), html.indexOf('id="schedule"'));
    const tiles = [...gallery.matchAll(/<li class="([^"]*)">(.*?)<\/li>/g)];
    expect(tiles).toHaveLength(1);
    expect(tiles[0]?.[2]).toContain('src="/web-demo/campaign-tile-5.svg"');
    expect((tiles[0]?.[1] ?? "").split(" ")).toContain("md:col-span-2");
  });

  it("caps the hero photo frame on wide screens", () => {
    const html = campaignHtml();
    const spacer = html.match(/<div aria-hidden="true" class="([^"]*md:aspect-\[16\/9\][^"]*)"/)?.[1]?.split(" ") ?? [];
    expect(spacer).toContain("md:max-h-[760px]");
  });

  it("adapts the layout when an image cannot be shown", () => {
    let doc = withSection(demoDocument("campaign", "Tu empresa"), "hero", (s) => {
      s.image.media = null;
    });
    doc = withSection(doc, "cards", (s) => {
      s.items[0]!.link = { label: "Ver charlas", href: "#schedule" };
      s.items[1]!.link = { label: "Ver talleres", href: "#schedule" };
      s.items[1]!.image!.media = null;
    });
    const html = campaignHtml(doc);
    const hero = html.slice(html.indexOf('id="hero"'), html.indexOf('id="value"'));
    expect(hero).not.toContain("<img");
    // Without a photo the band stays in flow instead of overlapping the header.
    expect(hero).not.toContain("-mt-12");
    expect(hero).toContain("<h1");
    const cards = html.slice(html.indexOf('id="cards"'), html.indexOf('id="gallery"'));
    // With a photo the link is the on-image surface pill; without one, a primary text link.
    expect(cards).toMatch(/<a href="#schedule" class="[^"]*bg-\[var\(--web-surface\)\][^"]*">Ver charlas<\/a>/);
    expect(cards).toMatch(/<a href="#schedule" class="[^"]*text-\[var\(--web-primary\)\][^"]*">Ver talleres<\/a>/);
  });

  it("renders the schedule as a hairline list", () => {
    const html = campaignHtml();
    const schedule = html.slice(html.indexOf('id="schedule"'), html.indexOf('id="testimonials"'));
    expect(schedule).toMatch(/<ol class="[^"]*border-t border-\[var\(--web-border\)\]/);
    expect(schedule.match(/<li class="[^"]*border-b border-\[var\(--web-border\)\]/g)).toHaveLength(4);
    expect(schedule).toContain("09:30");
  });

  it("renders the registration form disabled with the shared fields", () => {
    const html = campaignHtml();
    const form = html.slice(html.indexOf('id="form"'), html.indexOf('id="faq"'));
    for (const label of ["Nombre", "Apellidos", "Email", "Teléfono (opcional)", "Empresa (opcional)", "Mensaje"]) {
      expect(form).toContain(`>${label}</label>`);
    }
    expect(form).toMatch(/<fieldset[^>]*disabled/);
    expect(form).toContain("Inscribirme");
  });
});

describe("landing form modes", () => {
  // Templates whose demo document has a form section (the product template has none).
  const FORM_TEMPLATES = TEMPLATE_KEYS.filter((key) => demoDocument(key, "Tu empresa").sections.some((s) => s.type === "form"));
  const formHtml = (form?: LeadFormMode, template: TemplateKey = "services") => {
    const html = render(demoDocument(template, "Tu empresa"), "corporate_blue", template, demoMediaResolver, form);
    const start = html.indexOf('id="form"');
    return html.slice(start, html.indexOf("</section>", start));
  };

  // The input or textarea opening tag carrying a field name, whatever the attribute order.
  const control = (form: string, name: string) =>
    form.match(new RegExp(`<(?:input|textarea) [^>]*name="${name}"[^>]*>`))?.[0] ?? "";

  it("covers every template with a form", () => {
    expect(FORM_TEMPLATES).toEqual(["services", "campaign"]);
  });

  it.each(FORM_TEMPLATES)("%s renders the companyName input", (template) => {
    for (const mode of [undefined, { kind: "preview" }, { kind: "live", slug: "x" }] as const) {
      const form = formHtml(mode, template);
      expect(form).toMatch(/<input [^>]*name="companyName"/);
      expect(form).not.toContain('name="company"');
    }
  });

  it.each([{ kind: "preview" }, { kind: "live", slug: "x" }] as const)(
    "keeps the $kind form inert and post-only until hydration",
    (mode) => {
      // renderToStaticMarkup is the server render: no submit handler is attached yet.
      const form = formHtml(mode);
      expect(form).toMatch(/<form [^>]*method="post"/);
      // Native bubbles would pre-empt the Spanish Zod messages and aria-invalid.
      expect(form).toMatch(/<form [^>]*noValidate=""/);
      expect(form).toMatch(/<fieldset [^>]*disabled=""/);
      // Disabled only until hydration, not unavailable: no note describing it.
      expect(form).not.toMatch(/<fieldset[^>]*aria-describedby/);
    },
  );

  it("prepares the live form with required fields and a hidden honeypot", () => {
    const form = formHtml({ kind: "live", slug: "x" });
    expect(form).not.toContain("El envío del formulario todavía no está disponible.");
    for (const name of ["firstName", "lastName", "email", "message", "consent"]) {
      expect(control(form, name), name).toContain('required=""');
    }
    expect(control(form, "consent")).toContain('type="checkbox"');
    for (const name of ["phone", "companyName"]) expect(control(form, name), name).not.toContain('required=""');
    const honeypot = form.match(/<div aria-hidden="true"[^>]*>(?:(?!<\/div>).)*name="website"(?:(?!<\/div>).)*<\/div>/)?.[0] ?? "";
    expect(honeypot).toMatch(/<input [^>]*tabindex="-1"/i);
    expect(honeypot).toContain('autoComplete="off"');
  });

  it("prepares the preview form", () => {
    const form = formHtml({ kind: "preview" });
    expect(form).not.toContain("El envío del formulario todavía no está disponible.");
    expect(control(form, "firstName")).toContain('required=""');
    expect(form).toContain('name="website"');
  });
});

describe("shared site header", () => {
  it.each(["services", "product", "campaign"] as const)("%s renders the shared header markup", (template) => {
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
    expect(demoMediaResolver({ source: "demo", key: "services-hero" }, "desktop")).toEqual({
      src: "/web-demo/services-hero.svg",
    });
    expect(demoMediaResolver({ source: "upload", id: crypto.randomUUID(), variant: "4x3-0123456789abcd", widths: [640] }, "mobile")).toBeNull();
    expect(demoMediaResolver(null, "desktop")).toBeNull();
  });
});

describe("resolved images", () => {
  // Stands in for the upload resolver: a responsive set per ref and slot.
  const responsive: MediaResolver = (ref: MediaRef | null | undefined, slot) => {
    if (ref?.source !== "demo") return null;
    const base = `/img/${ref.key}-${slot}`;
    return { src: `${base}-640.webp`, srcSet: `${base}-640.webp 640w, ${base}-1280.webp 1280w`, width: 1280, height: 960 };
  };

  it("renders srcset and sizes when the resolver gives a responsive set", () => {
    const html = render(demoDocument("services", "Tu empresa"), "corporate_blue", "services", responsive);
    const hero = html.slice(html.indexOf('id="hero"'), html.indexOf("</section>", html.indexOf('id="hero"')));
    const img = hero.match(/<img [^>]*>/)?.[0] ?? "";
    expect(img).toContain('src="/img/services-hero-desktop-640.webp"');
    expect(img).toContain('srcSet="/img/services-hero-desktop-640.webp 640w, /img/services-hero-desktop-1280.webp 1280w"');
    expect(img).toContain('sizes="100vw"');
    expect(img).toContain('width="1280"');
    expect(img).toContain('height="960"');
  });

  it("omits srcset and sizes for a single source", () => {
    const html = render(demoDocument("services", "Tu empresa"));
    expect(html).not.toMatch(/srcSet=|sizes=/);
  });

  it("feeds the campaign hero mobile source from the mobile resolved image", () => {
    const html = render(demoDocument("campaign", "Tu empresa"), "corporate_blue", "campaign", responsive);
    const hero = html.slice(html.indexOf('id="hero"'), html.indexOf('id="value"'));
    expect(hero).toContain(
      '<picture><source media="(max-width: 767px)" srcSet="/img/campaign-hero-mobile-mobile-640.webp 640w, /img/campaign-hero-mobile-mobile-1280.webp 1280w" sizes="100vw" width="1280" height="960"/><img src="/img/campaign-hero-desktop-640.webp"',
    );
    // The mobile source carries the size of the mobile image.
    expect(hero).toMatch(/<source media="\(max-width: 767px\)"[^>]* width="1280" height="960"\/>/);
    // Without a mobile image the mobile slot of the desktop image still differs, so the picture stays.
    const doc = withSection(demoDocument("campaign", "Tu empresa"), "hero", (s) => {
      s.image.mobileMedia = null;
    });
    const plain = render(doc, "corporate_blue", "campaign", responsive);
    expect(plain.slice(plain.indexOf('id="hero"'), plain.indexOf('id="value"'))).toContain(
      'srcSet="/img/campaign-hero-mobile-640.webp 640w, /img/campaign-hero-mobile-1280.webp 1280w"',
    );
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

  it("renders every template", async () => {
    for (const key of TEMPLATE_KEYS) {
      expect(TEMPLATE_RENDERERS[key], key).toBeTypeOf("function");
      const html = renderToStaticMarkup(await page(key, "corporate_blue"));
      expect(html).toContain(`data-template="${key}"`);
    }
  });

  it("returns notFound for unknown keys", async () => {
    await expect(page("nope", "corporate_blue")).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(page("services", "nope")).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
