import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ScaledFrame } from "@/app/(crm)/web-pages/scaled-frame";
import type { WebPageDetail, WebPageRow } from "@/lib/services/web/pages";

vi.mock("server-only", () => ({}));
vi.mock("@/app/(crm)/web-pages/media-actions", () => ({ listPageMediaAction: vi.fn() }));

const { state, requireUser } = vi.hoisted(() => ({
  state: { page: null as unknown as WebPageDetail, list: [] as WebPageRow[] },
  requireUser: vi.fn(),
}));

vi.mock("@/lib/services/web/pages", () => ({
  getWebPage: vi.fn(async () => state.page),
  listWebPages: vi.fn(async () => state.list),
}));
vi.mock("@/lib/auth", () => ({ requireUser }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "crm.example.com" }) }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/app/(crm)/web-pages/actions", () => ({
  updateWebPageSettingsAction: vi.fn(),
  createPreviewLinkAction: vi.fn(),
  publishWebPageAction: vi.fn(),
  unpublishWebPageAction: vi.fn(),
}));

import WebPageDetailPage from "@/app/(crm)/web-pages/[id]/page";
import WebPagesPage from "@/app/(crm)/web-pages/page";
import { PublishPanel } from "@/app/(crm)/web-pages/[id]/publish-panel";
import { isSettingsDirty, UnsavedSettingsContext } from "@/app/(crm)/web-pages/[id]/unsaved-settings";

const basePage: WebPageDetail = {
  id: "page-1",
  internal_name: "Campaña primavera",
  public_name: "Reformas Primavera",
  slug: "reformas-primavera",
  template: "services",
  palette: "corporate_blue",
  status: "draft",
  updated_at: "2026-11-16T10:00:00Z",
  objective: null,
  campaign: null,
  created_at: "2026-11-16T10:00:00Z",
  draft_document: {},
  draftVersion: 1,
  meta: null,
  everPublished: false,
  publishedRevisionId: null,
  previousPublishedRevisionId: null,
  previewToken: null,
};

const asRole = (role: "ADMIN" | "EMPLOYEE") =>
  requireUser.mockResolvedValue({ user: { id: "u1" }, profile: { id: "u1", role, can_manage_web: true } });

beforeEach(() => {
  state.page = { ...basePage };
  asRole("ADMIN");
});

const render = async (device?: string) =>
  renderToStaticMarkup(
    await WebPageDetailPage({ params: Promise.resolve({ id: "page-1" }), searchParams: Promise.resolve({ device }) }),
  );

/** Visible text of every <button>, so labels inside other copy do not count. */
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => (m[1] ?? "").replace(/<[^>]+>/g, "").trim());

describe("web page detail", () => {
  it("previews the requested device", async () => {
    expect(await render("mobile")).toContain("width:390px");
  });

  it("falls back to desktop for unknown or inherited object keys", async () => {
    for (const device of [undefined, "watch", "toString", "constructor", "__proto__"]) {
      expect(await render(device), String(device)).toContain("width:1280px");
    }
  });

  it("links to the content editor", async () => {
    expect(await render()).toMatch(/<a[^>]*href="\/web-pages\/page-1\/edit"[^>]*>.*?Editar contenido<\/a>/);
  });

  it("links to the history, also on an archived page", async () => {
    expect(await render()).toMatch(/<a[^>]*href="\/web-pages\/page-1\/history"[^>]*>.*?Historial<\/a>/);
    state.page = { ...basePage, status: "archived" };
    expect(await render()).toContain('href="/web-pages/page-1/history"');
  });

  it("hides Editar contenido on an archived page", async () => {
    state.page = { ...basePage, status: "archived" };
    const html = await render();
    expect(html).not.toContain("Editar contenido");
    expect(html).not.toContain('href="/web-pages/page-1/edit"');
  });

  it("redirects users without the web permission", async () => {
    requireUser.mockResolvedValue({ user: { id: "u1" }, profile: { id: "u1", role: "EMPLOYEE", can_manage_web: false } });
    await expect(render()).rejects.toThrow("NEXT_REDIRECT /dashboard");
  });

  it("hides publishing actions from non-admins and explains why", async () => {
    asRole("EMPLOYEE");
    const html = await render();
    expect(html).toContain("Publicación");
    expect(html).toContain("Solo un administrador puede publicar.");
    expect(buttons(html)).not.toContain("Publicar");
    expect(buttons(html)).not.toContain("Despublicar");
  });

  it("offers Publicar on a draft to admins", async () => {
    const html = await render();
    expect(buttons(html)).toContain("Publicar");
    expect(buttons(html)).not.toContain("Despublicar");
    expect(html).not.toContain("Solo un administrador puede publicar.");
  });

  it("offers Publicar cambios and Despublicar on a published page with its public link", async () => {
    state.page = { ...basePage, status: "published", everPublished: true };
    const html = await render();
    expect(buttons(html)).toEqual(expect.arrayContaining(["Publicar cambios", "Despublicar"]));
    expect(html).toContain('href="https://crm.example.com/p/reformas-primavera"');
  });

  it("lists blocking errors and disables publishing", async () => {
    const html = await render();
    expect(html).toContain("El contenido de la página no es válido.");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Publicar<\/button>/);
  });

  it("keeps the slug editable until the page has been published", async () => {
    expect(await render()).not.toMatch(/<input[^>]*id="settings-slug"[^>]*readOnly/);
    state.page = { ...basePage, status: "unpublished", everPublished: true };
    const html = await render();
    expect(html).toMatch(/<input[^>]*id="settings-slug"[^>]*readOnly=""/);
    expect(html).toContain("La dirección no se puede cambiar después de publicar.");
  });

  it("fills the settings form from the stored meta, or empty when it is invalid", async () => {
    state.page = {
      ...basePage,
      meta: { seoTitle: "Reformas en primavera", seoDescription: "", ogImage: { media: null, crop: null }, favicon: { media: null, crop: null }, privacyUrl: "https://example.com/privacidad" },
    };
    const html = await render();
    expect(html).toContain('value="Reformas en primavera"');
    expect(html).toContain("21/70");
    expect(html).toContain('value="https://example.com/privacidad"');
    state.page = { ...basePage, meta: null };
    expect(await render()).toContain("0/70");
  });

  it("shows the private preview link with a copy button when it exists", async () => {
    expect(buttons(await render())).toContain("Crear enlace");
    state.page = { ...basePage, previewToken: "tok123" };
    const html = await render();
    expect(html).toContain('value="https://crm.example.com/p/preview/tok123"');
    expect(buttons(html)).toEqual(expect.arrayContaining(["Cambiar enlace", "Copiar"]));
  });
});

describe("unsaved settings guard", () => {
  const image = { media: null, crop: null };
  const saved = { seoTitle: "a", seoDescription: "b", privacyUrl: "c", slug: "d", ogImage: image, favicon: image };

  it("detects any changed settings field", () => {
    expect(isSettingsDirty(saved, { ...saved })).toBe(false);
    for (const key of ["seoTitle", "seoDescription", "privacyUrl", "slug"] as const) {
      expect(isSettingsDirty(saved, { ...saved, [key]: "x" }), key).toBe(true);
    }
    for (const key of ["ogImage", "favicon"] as const) {
      const media = { source: "demo" as const, key: "services-hero" as const };
      expect(isSettingsDirty(saved, { ...saved, [key]: { media, crop: null } }), key).toBe(true);
    }
  });

  const panel = (dirty: boolean, status: "draft" | "published" | "archived") =>
    renderToStaticMarkup(
      <UnsavedSettingsContext value={{ dirty, setDirty: () => {} }}>
        <PublishPanel pageId="page-1" draftVersion={1} status={status} canPublish publicUrl={null} issues={[]} />
      </UnsavedSettingsContext>,
    );

  it("disables publishing with a note while settings are unsaved", () => {
    const html = panel(true, "draft");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Publicar<\/button>/);
    expect(html).toContain("Guarda los ajustes antes de publicar.");
  });

  it("shows no unsaved-settings note on an archived page", () => {
    expect(panel(true, "archived")).not.toContain("Guarda los ajustes antes de publicar.");
  });

  it("keeps Despublicar available while settings are unsaved", () => {
    const html = panel(true, "published");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Publicar cambios<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Despublicar<\/button>/);
  });

  const withIssues = (status: "draft" | "archived") =>
    renderToStaticMarkup(
      <UnsavedSettingsContext value={{ dirty: false, setDirty: () => {} }}>
        <PublishPanel
          pageId="page-1"
          draftVersion={1}
          status={status}
          canPublish
          publicUrl={null}
          issues={[
            { level: "warning", message: "Hay imágenes sin texto alternativo en esta sección.", sectionId: "sec-1" },
            { level: "error", message: "El contenido de la página no es válido." },
          ]}
        />
      </UnsavedSettingsContext>,
    );

  it("links issues of a section to it in the editor and keeps the others as text", () => {
    const html = withIssues("draft");
    expect(html).toMatch(/<a[^>]*href="\/web-pages\/page-1\/edit\?section=sec-1"[^>]*>Hay imágenes sin texto alternativo en esta sección\.<\/a>/);
    expect(html).not.toMatch(/<a[^>]*>El contenido de la página no es válido\.<\/a>/);
    expect(html).toContain("El contenido de la página no es válido.");
  });

  it("keeps the issues of an archived page as text, since it cannot be edited", () => {
    const html = withIssues("archived");
    expect(html).toContain("Hay imágenes sin texto alternativo en esta sección.");
    expect(html).not.toContain("/edit?section=");
  });

  it("allows publishing and hides the note when settings are saved", () => {
    const html = panel(false, "draft");
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Publicar<\/button>/);
    expect(html).not.toContain("Guarda los ajustes antes de publicar.");
  });
});

describe("web pages list", () => {
  it("links the public page only for published pages", async () => {
    state.list = [
      { ...basePage, id: "a", slug: "publicada", status: "published" },
      { ...basePage, id: "b", slug: "borrador", status: "draft" },
      { ...basePage, id: "c", slug: "retirada", status: "unpublished" },
    ];
    const html = renderToStaticMarkup(await WebPagesPage());
    expect(html).toContain('href="https://crm.example.com/p/publicada"');
    expect(html).not.toContain('href="https://crm.example.com/p/borrador"');
    expect(html).not.toContain('href="https://crm.example.com/p/retirada"');
    expect(html).toContain("/p/borrador");
  });
});

describe("ScaledFrame", () => {
  const frame = (interactive?: boolean) =>
    renderToStaticMarkup(<ScaledFrame src="/x" title="Vista" width={100} height={100} scale={1} interactive={interactive} />);

  it("hides non-interactive thumbnails from assistive technology", () => {
    expect(frame(false)).toContain('aria-hidden="true"');
    expect(frame(false)).toContain('tabindex="-1"');
  });

  it("keeps interactive frames exposed", () => {
    expect(frame()).not.toContain("aria-hidden");
  });
});
