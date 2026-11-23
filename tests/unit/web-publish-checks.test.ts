import { afterEach, describe, expect, it, vi } from "vitest";
import { webPageMetaSchema } from "@/lib/web/document";
import { checkForPublish } from "@/lib/web/publish-checks";
import { previewPageUrl, publicPageUrl, siteUrl } from "@/lib/web/site-url";
import { demoDocument } from "@/lib/web/demo-content";
import { TEMPLATE_KEYS, type TemplateKey } from "@/lib/web/templates";
import type { MediaRef, WebDocument } from "@/lib/web/document";
import { variantKey, type ImageRatio } from "@/lib/web/media/variants";

const PRIVACY = "https://acme.dev/privacidad";

function doc(template: TemplateKey, privacyUrl = PRIVACY): WebDocument {
  const d = demoDocument(template, "Acme");
  return { ...d, meta: { ...d.meta, privacyUrl } };
}

const MEDIA_ID = "7a1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";
const run = (document: unknown, template: TemplateKey = "services", slug = "acme", mediaIds: string[] = [MEDIA_ID]) =>
  checkForPublish({ document, template, slug, mediaIds });
const upload = (ratio: ImageRatio): MediaRef => ({
  source: "upload",
  id: MEDIA_ID,
  variant: variantKey(ratio, null),
  widths: [640],
});
const withHeroImage = (d: WebDocument, media: MediaRef, alt = "Foto"): WebDocument => ({
  ...d,
  sections: d.sections.map((s) => (s.type === "hero" ? { ...s, image: { media, alt } } : s)),
});
const errors = (issues: ReturnType<typeof run>) => issues.filter((i) => i.level === "error");

describe("checkForPublish", () => {
  it.each(TEMPLATE_KEYS)("has no errors for the %s demo with a privacy URL", (template) => {
    expect(errors(run(doc(template), template))).toEqual([]);
  });

  it("requires the privacy URL when the form is visible", () => {
    const issues = errors(run(doc("services", ""), "services"));
    expect(issues.map((i) => i.message)).toContain(
      "Añade la URL de la política de privacidad para publicar el formulario.",
    );
  });

  it("does not require the privacy URL when the form is hidden", () => {
    const d = doc("services", "");
    const hidden = { ...d, sections: d.sections.map((s) => (s.type === "form" ? { ...s, hidden: true } : s)) };
    // Hiding the form also breaks "#form" links, so only the privacy rule is asserted.
    expect(errors(run(hidden)).filter((i) => /privacidad/.test(i.message))).toEqual([]);
  });

  it("reports an unsafe href as an error naming its section", () => {
    const d = doc("services");
    const bad = {
      ...d,
      sections: d.sections.map((s) =>
        s.type === "hero" ? { ...s, primaryCta: { label: "Ir", href: "#no-existe" } } : s,
      ),
    };
    const issue = errors(run(bad)).find((i) => i.message.includes("#no-existe"));
    expect(issue?.message).toContain("Portada");
  });

  it("warns, not errors, on empty alt of a media image", () => {
    const d = doc("services");
    const noAlt = {
      ...d,
      sections: d.sections.map((s) => (s.type === "hero" ? { ...s, image: { ...s.image, alt: "" } } : s)),
    };
    const issues = run(noAlt);
    expect(errors(issues)).toEqual([]);
    const warning = issues.find((i) => i.level === "warning" && i.sectionId === noAlt.sections[1]?.id);
    expect(warning).toBeDefined();
  });

  it("accepts an uploaded image framed for its slot", () => {
    expect(errors(run(withHeroImage(doc("services"), upload("4x3"))))).toEqual([]);
  });

  it("errors on an uploaded image framed with another template's ratio", () => {
    expect(errors(run(withHeroImage(doc("services"), upload("16x9")))).map((i) => i.message)).toEqual([
      'La imagen de "Portada · Imagen" no tiene el encuadre de esta plantilla.',
    ]);
  });

  it("checks the separate mobile image against the mobile ratio", () => {
    const d = doc("campaign");
    const withMobile = {
      ...d,
      sections: d.sections.map((s) =>
        s.type === "hero" ? { ...s, image: { ...s.image, mobileMedia: upload("16x9") } } : s,
      ),
    };
    expect(errors(run(withMobile, "campaign")).map((i) => i.message)).toEqual([
      'La imagen de "Portada · Imagen (móvil)" no tiene el encuadre de esta plantilla.',
    ]);
  });

  it("checks the social image and favicon ratios", () => {
    const d = doc("services");
    const meta = { ...d.meta, ogImage: { media: upload("1x1"), crop: null }, favicon: { media: upload("1x1"), crop: null } };
    expect(errors(run({ ...d, meta })).map((i) => i.message)).toEqual([
      'La imagen de "Ajustes de la página · Imagen para redes sociales" no tiene el encuadre de esta plantilla.',
    ]);
  });

  it("errors on an uploaded image that is not in the page's media", () => {
    expect(errors(run(withHeroImage(doc("services"), upload("4x3")), "services", "acme", [])).map((i) => i.message)).toEqual([
      'La imagen de "Portada · Imagen" no está entre las imágenes de esta landing.',
    ]);
  });

  it("ignores uploaded images of hidden sections", () => {
    const withCard = {
      ...doc("services"),
      sections: doc("services").sections.map((s) =>
        s.type === "cards"
          ? { ...s, hidden: true, items: s.items.map((item) => ({ ...item, image: { media: upload("16x9"), alt: "x" } })) }
          : s,
      ),
    };
    // Hiding the cards also breaks "#cards" links, so only image issues are asserted.
    expect(errors(run(withCard, "services", "acme", [])).filter((i) => /imagen/i.test(i.message))).toEqual([]);
  });

  it("warns on an uploaded image without alt", () => {
    const d = withHeroImage(doc("services"), upload("4x3"), "");
    const issues = run(d);
    expect(errors(issues)).toEqual([]);
    expect(issues.some((i) => i.level === "warning" && i.sectionId === d.sections[1]?.id)).toBe(true);
  });

  it("warns on an empty SEO title", () => {
    const d = doc("services");
    const issues = run({ ...d, meta: { ...d.meta, seoTitle: "" } });
    expect(errors(issues)).toEqual([]);
    expect(issues.some((i) => i.level === "warning" && /título/i.test(i.message))).toBe(true);
  });

  it("errors on an invalid slug", () => {
    expect(errors(run(doc("services"), "services", "Bad Slug")).length).toBeGreaterThan(0);
  });

  it("errors on a document that does not match the schema", () => {
    expect(errors(run({ nope: true })).length).toBeGreaterThan(0);
  });
});

describe("webPageMetaSchema", () => {
  const meta = { seoTitle: "t", seoDescription: "d", ogImage: null, favicon: null, privacyUrl: "" };

  it("accepts an empty or https privacy URL", () => {
    expect(webPageMetaSchema.safeParse(meta).success).toBe(true);
    expect(webPageMetaSchema.safeParse({ ...meta, privacyUrl: PRIVACY }).success).toBe(true);
  });

  it("rejects an http privacy URL", () => {
    expect(webPageMetaSchema.safeParse({ ...meta, privacyUrl: "http://acme.dev/p" }).success).toBe(false);
  });

  it("enforces SEO limits", () => {
    expect(webPageMetaSchema.safeParse({ ...meta, seoTitle: "a".repeat(70) }).success).toBe(true);
    expect(webPageMetaSchema.safeParse({ ...meta, seoTitle: "a".repeat(71) }).success).toBe(false);
    expect(webPageMetaSchema.safeParse({ ...meta, seoDescription: "a".repeat(161) }).success).toBe(false);
  });
});

describe("siteUrl", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("prefers NEXT_PUBLIC_SITE_URL and strips trailing slashes", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://crm.acme.dev//");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "vercel.acme.dev");
    expect(siteUrl("host.dev")).toBe("https://crm.acme.dev");
  });

  it("falls back to the Vercel production URL with https", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "vercel.acme.dev");
    expect(siteUrl("host.dev")).toBe("https://vercel.acme.dev");
  });

  it("falls back to the request host", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    expect(siteUrl("host.dev")).toBe("https://host.dev");
    expect(siteUrl("localhost:3000")).toBe("http://localhost:3000");
  });

  it("builds the public page URL", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://crm.acme.dev/");
    expect(publicPageUrl("acme")).toBe("https://crm.acme.dev/p/acme");
  });

  it("builds the private preview URL", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://crm.acme.dev/");
    expect(previewPageUrl("tok")).toBe("https://crm.acme.dev/p/preview/tok");
  });
});
