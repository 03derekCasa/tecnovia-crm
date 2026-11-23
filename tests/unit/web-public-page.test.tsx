import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// next/font/google only works through the Next compiler, not under Vitest.
vi.mock("@/lib/web/fonts", () => ({
  interFont: { className: "inter", variable: "inter-var", style: { fontFamily: "Inter" } },
  bebasFont: { className: "bebas", variable: "bebas-var", style: { fontFamily: "Bebas Neue" } },
}));

type Result = { data: unknown; error: { code?: string; message: string } | null };
type Query = Record<string, ReturnType<typeof vi.fn>> & { then: (ok: (r: Result) => unknown) => unknown };

const { tables, queries, publicFrom, adminFrom } = vi.hoisted(() => {
  const tables: Record<string, Result> = {};
  const queries: { client: "public" | "admin"; table: string; q: Query }[] = [];
  const makeFrom = (client: "public" | "admin") =>
    vi.fn((table: string) => {
      const result = tables[table] ?? { data: null, error: null };
      const q = {} as Query;
      for (const m of ["select", "eq", "neq", "in", "order", "abortSignal"]) q[m] = vi.fn(() => q);
      q.maybeSingle = vi.fn(async () => result);
      q.then = (ok) => Promise.resolve(result).then(ok);
      queries.push({ client, table, q });
      return q;
    });
  return { tables, queries, publicFrom: makeFrom("public"), adminFrom: makeFrom("admin") };
});

vi.mock("@/lib/supabase/public", () => ({
  createPublicClient: () => ({
    from: publicFrom,
    storage: {
      from: (bucket: string) => ({
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://public.test/${bucket}/${path}` } }),
      }),
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: adminFrom }) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "crm.example.com" }) }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

import PublicLandingPage, { generateMetadata } from "@/app/p/[slug]/page";
import PreviewLandingPage, { generateMetadata as generatePreviewMetadata } from "@/app/p/preview/[token]/page";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { config as proxyConfig, PROTECTED_PREFIXES } from "@/proxy";
import { getPreviewPage, getPublishedPage, listPublishedSlugs } from "@/lib/services/web/public";
import { demoDocument } from "@/lib/web/demo-content";
import type { WebDocument } from "@/lib/web/document";
import { variantKey } from "@/lib/web/media/variants";

const PAGE_ID = "6f1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";
const MEDIA_ID = "7a1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";
const REVISION_ID = "3a1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";
const TOKEN = "a".repeat(64);

function documentWithHero(title: string, meta: Partial<WebDocument["meta"]> = {}): WebDocument {
  const doc = demoDocument("services", "Reformas Primavera");
  return {
    ...doc,
    meta: { ...doc.meta, ...meta },
    sections: doc.sections.map((s) => (s.type === "hero" ? { ...s, title } : s)),
  };
}

function publishPage(document: unknown, companyName: string | null = "Tecnovia") {
  tables.web_pages = {
    data: { slug: "reformas-primavera", public_name: "Reformas Primavera", published_revision_id: REVISION_ID },
    error: null,
  };
  tables.web_page_revisions = {
    data: {
      page_id: PAGE_ID,
      document,
      template: "services",
      palette: "natural_earth",
      company_name: companyName,
      created_at: "2026-11-17T10:00:00Z",
    },
    error: null,
  };
}

const params = <T,>(value: T) => ({ params: Promise.resolve(value) });
const callsOf = (q: Query, method: string) => q[method]!.mock.calls;

beforeEach(() => {
  vi.clearAllMocks();
  queries.length = 0;
  for (const key of Object.keys(tables)) delete tables[key];
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
});

describe("getPublishedPage", () => {
  it("returns null when the slug is not a published page", async () => {
    tables.web_pages = { data: null, error: null };
    await expect(getPublishedPage("reformas-primavera")).resolves.toBeNull();
    const pageQuery = queries.find((x) => x.table === "web_pages")!;
    expect(pageQuery.client).toBe("public");
    expect(callsOf(pageQuery.q, "eq")).toContainEqual(["status", "published"]);
    expect(callsOf(pageQuery.q, "eq")).toContainEqual(["slug", "reformas-primavera"]);
    expect(queries.some((x) => x.table === "web_page_revisions")).toBe(false);
  });

  it("returns null when the published revision is missing", async () => {
    publishPage(null);
    tables.web_page_revisions = { data: null, error: null };
    await expect(getPublishedPage("reformas-primavera")).resolves.toBeNull();
    const revisionQuery = queries.find((x) => x.table === "web_page_revisions")!;
    expect(callsOf(revisionQuery.q, "eq")).toContainEqual(["id", REVISION_ID]);
  });

  it("returns null when the stored document is invalid", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    publishPage({ schemaVersion: 99 });
    await expect(getPublishedPage("reformas-primavera")).resolves.toBeNull();
    error.mockRestore();
  });

  it("returns null without querying for a malformed slug", async () => {
    await expect(getPublishedPage("../Nope")).resolves.toBeNull();
    expect(publicFrom).not.toHaveBeenCalled();
  });

  it("returns the published snapshot, never the draft", async () => {
    publishPage(documentWithHero("Publicado"));
    const page = await getPublishedPage("reformas-primavera");
    expect(page).toMatchObject({
      slug: "reformas-primavera",
      template: "services",
      palette: "natural_earth",
      companyName: "Tecnovia",
      publishedAt: "2026-11-17T10:00:00Z",
      pageId: PAGE_ID,
    });
    const selected = queries.flatMap((x) => callsOf(x.q, "select").map((c) => String(c[0])));
    expect(selected.join(" ")).not.toMatch(/draft_document|preview_token/);
  });

  it("throws on database errors instead of hiding them as 404", async () => {
    tables.web_pages = { data: null, error: { message: "boom" } };
    await expect(getPublishedPage("reformas-primavera")).rejects.toThrow();
  });
});

describe("/p/[slug] page", () => {
  it("renders the revision document with one H1", async () => {
    publishPage(documentWithHero("Publicado"));
    const html = renderToStaticMarkup(await PublicLandingPage(params({ slug: "reformas-primavera" })));
    expect(html).toContain("Publicado");
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).not.toContain("Vista previa del borrador");
  });

  it("renders the live form", async () => {
    publishPage(documentWithHero("Publicado"));
    const html = renderToStaticMarkup(await PublicLandingPage(params({ slug: "reformas-primavera" })));
    expect(html).toContain('name="website"');
    expect(html).not.toContain("El envío del formulario todavía no está disponible.");
  });

  it("is a 404 when the page is not published", async () => {
    tables.web_pages = { data: null, error: null };
    await expect(PublicLandingPage(params({ slug: "reformas-primavera" }))).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("builds absolute title, description, canonical and Open Graph metadata", async () => {
    publishPage(documentWithHero("Publicado", { seoTitle: "Reformas SEO", seoDescription: "Descripción SEO" }));
    const metadata = await generateMetadata(params({ slug: "reformas-primavera" }));
    const url = "https://crm.example.com/p/reformas-primavera";
    expect(metadata.title).toEqual({ absolute: "Reformas SEO" });
    expect(metadata.description).toBe("Descripción SEO");
    expect(metadata.alternates?.canonical).toBe(url);
    expect(metadata.openGraph).toMatchObject({
      title: "Reformas SEO",
      description: "Descripción SEO",
      url,
      type: "website",
      siteName: "Tecnovia",
    });
    expect(metadata.openGraph).not.toHaveProperty("images");
    expect(metadata).not.toHaveProperty("icons");
  });

  it("adds the social image and the favicon from web-public", async () => {
    const og = variantKey("1.91x1", null);
    const icon = variantKey("1x1", { x: 0.1, y: 0, width: 0.5, height: 0.5 });
    publishPage(
      documentWithHero("Publicado", {
        ogImage: { media: { source: "upload", id: MEDIA_ID, variant: og, widths: [640, 1200] }, crop: null },
        favicon: {
          media: { source: "upload", id: MEDIA_ID, variant: icon, widths: [192, 512, 640] },
          crop: { x: 0.1, y: 0, width: 0.5, height: 0.5 },
        },
      }),
    );
    const metadata = await generateMetadata(params({ slug: "reformas-primavera" }));
    const url = (key: string, w: number) => `https://public.test/web-public/${PAGE_ID}/${MEDIA_ID}/${key}-${w}.webp`;
    expect(metadata.openGraph).toMatchObject({
      images: [
        {
          url: `https://public.test/web-public/${PAGE_ID}/${MEDIA_ID}/${og}-1200.jpg`,
          width: 1200,
          height: 628,
          type: "image/jpeg",
        },
      ],
    });
    expect(metadata.icons).toEqual({
      icon: [
        { url: url(icon, 192), sizes: "192x192", type: "image/webp" },
        { url: url(icon, 512), sizes: "512x512", type: "image/webp" },
      ],
    });
  });

  it("renders uploaded images from web-public", async () => {
    const key = variantKey("4x3", null);
    const doc = documentWithHero("Publicado");
    publishPage({
      ...doc,
      sections: doc.sections.map((s) =>
        s.type === "hero"
          ? { ...s, image: { media: { source: "upload", id: MEDIA_ID, variant: key, widths: [640, 1280] }, alt: "Reforma" } }
          : s,
      ),
    });
    const html = renderToStaticMarkup(await PublicLandingPage(params({ slug: "reformas-primavera" })));
    const url = (w: number) => `https://public.test/web-public/${PAGE_ID}/${MEDIA_ID}/${key}-${w}.webp`;
    expect(html).toContain(`${url(640)} 640w, ${url(1280)} 1280w`);
    expect(html).not.toContain(`${key}-1920`);
  });

  it("falls back to the public name and omits siteName without a company name", async () => {
    publishPage(documentWithHero("Publicado", { seoTitle: "", seoDescription: "" }), null);
    const metadata = await generateMetadata(params({ slug: "reformas-primavera" }));
    expect(metadata.title).toEqual({ absolute: "Reformas Primavera" });
    // null keeps the CRM description of the root layout off the public page.
    expect(metadata.description).toBeNull();
    expect(metadata.openGraph).not.toHaveProperty("siteName");
  });

  it("uses NEXT_PUBLIC_SITE_URL for the canonical when set", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.tecnovia.es");
    publishPage(documentWithHero("Publicado"));
    const metadata = await generateMetadata(params({ slug: "reformas-primavera" }));
    expect(metadata.alternates?.canonical).toBe("https://www.tecnovia.es/p/reformas-primavera");
  });
});

describe("preview", () => {
  const previewRow = (status: string) => ({
    id: PAGE_ID,
    slug: "reformas-primavera",
    public_name: "Reformas Primavera",
    template: "services",
    palette: "corporate_blue",
    status,
    draft_document: documentWithHero("Borrador"),
  });

  it("returns null for an unknown token", async () => {
    tables.web_pages = { data: null, error: null };
    await expect(getPreviewPage(TOKEN)).resolves.toBeNull();
    const pageQuery = queries.find((x) => x.table === "web_pages")!;
    expect(pageQuery.client).toBe("admin");
    expect(callsOf(pageQuery.q, "eq")).toContainEqual(["preview_token", TOKEN]);
    expect(callsOf(pageQuery.q, "neq")).toContainEqual(["status", "archived"]);
    expect(callsOf(pageQuery.q, "abortSignal")).toHaveLength(1);
  });

  it("returns null without querying for a malformed token", async () => {
    await expect(getPreviewPage("nope")).resolves.toBeNull();
    expect(adminFrom).not.toHaveBeenCalled();
  });

  it("renders the draft with the preview banner", async () => {
    tables.web_pages = { data: previewRow("draft"), error: null };
    tables.company_settings = { data: { trade_name: "Tecnovia" }, error: null };
    const html = renderToStaticMarkup(await PreviewLandingPage(params({ token: TOKEN })));
    expect(html).toContain("Borrador");
    expect(html).toContain("Vista previa del borrador");
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    // The preview form validates locally, so it is not the unavailable (disabled) form.
    expect(html).toContain('name="website"');
    expect(html).not.toContain("El envío del formulario todavía no está disponible.");
  });

  it("is a 404 for an unknown token", async () => {
    tables.web_pages = { data: null, error: null };
    await expect(PreviewLandingPage(params({ token: TOKEN }))).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("has noindex metadata titled with the public name when the SEO title is empty", async () => {
    tables.web_pages = {
      data: { ...previewRow("published"), draft_document: documentWithHero("Borrador", { seoTitle: "" }) },
      error: null,
    };
    const metadata = await generatePreviewMetadata(params({ token: TOKEN }));
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.title).toEqual({ absolute: "Vista previa · Reformas Primavera" });
  });

  it("is noindex even for an unknown token", async () => {
    tables.web_pages = { data: null, error: null };
    const metadata = await generatePreviewMetadata(params({ token: TOKEN }));
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});

describe("sitemap and robots", () => {
  it("lists only published slugs with their publish date", async () => {
    tables.web_pages = {
      data: [
        { slug: "reformas-primavera", published_revision_id: REVISION_ID },
        { slug: "otra-landing", published_revision_id: "4b1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e" },
      ],
      error: null,
    };
    tables.web_page_revisions = {
      data: [
        { id: REVISION_ID, created_at: "2026-11-17T10:00:00Z" },
        { id: "4b1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e", created_at: "2026-11-16T09:00:00Z" },
      ],
      error: null,
    };
    await expect(listPublishedSlugs()).resolves.toEqual([
      { slug: "reformas-primavera", publishedAt: "2026-11-17T10:00:00Z" },
      { slug: "otra-landing", publishedAt: "2026-11-16T09:00:00Z" },
    ]);
    const pageQuery = queries.find((x) => x.table === "web_pages")!;
    expect(pageQuery.client).toBe("public");
    expect(callsOf(pageQuery.q, "eq")).toContainEqual(["status", "published"]);

    await expect(sitemap()).resolves.toEqual([
      { url: "https://crm.example.com/p/reformas-primavera", lastModified: "2026-11-17T10:00:00Z" },
      { url: "https://crm.example.com/p/otra-landing", lastModified: "2026-11-16T09:00:00Z" },
    ]);
  });

  it("returns an empty sitemap when nothing is published", async () => {
    tables.web_pages = { data: [], error: null };
    await expect(sitemap()).resolves.toEqual([]);
    expect(queries.some((x) => x.table === "web_page_revisions")).toBe(false);
  });

  it("allows /p/, disallows previews and CRM paths, and points to the sitemap", async () => {
    const result = await robots();
    const rules = Array.isArray(result.rules) ? result.rules[0]! : result.rules;
    expect(rules.allow).toContain("/p/");
    expect(rules.disallow).toEqual(expect.arrayContaining(["/p/preview/", "/dashboard", "/web-pages", "/api/"]));
    expect(result.sitemap).toBe("https://crm.example.com/sitemap.xml");
  });

  it("keeps /p out of the auth proxy", () => {
    expect(PROTECTED_PREFIXES.some((prefix) => "/p/reformas-primavera".startsWith(prefix))).toBe(false);
    expect(proxyConfig.matcher.some((m) => m.startsWith("/p/") || m === "/p")).toBe(false);
  });
});
