import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WebPageDetail } from "@/lib/services/web/pages";
import { demoDocument } from "@/lib/web/demo-content";
import type { WebDocument } from "@/lib/web/document";

vi.mock("server-only", () => ({}));
vi.mock("@/app/(crm)/web-pages/media-actions", () => ({ listPageMediaAction: vi.fn() }));

const { state, requireUser } = vi.hoisted(() => ({
  state: { page: null as unknown as WebPageDetail | null },
  requireUser: vi.fn(),
}));

vi.mock("@/lib/services/web/pages", () => ({ getWebPage: vi.fn(async () => state.page) }));
vi.mock("@/lib/auth", () => ({ requireUser }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/app/(crm)/web-pages/actions", () => ({ saveDraftAction: vi.fn(), changeDesignAction: vi.fn(), saveRevisionAction: vi.fn() }));

import EditWebPagePage from "@/app/(crm)/web-pages/[id]/edit/page";
import { ConflictBanner, EditorTopBar, saveStateLabel } from "@/app/(crm)/web-pages/[id]/edit/top-bar";
import { SectionsPanel } from "@/app/(crm)/web-pages/[id]/edit/sections-panel";
import { draftPreviewSrc } from "@/app/(crm)/web-pages/[id]/edit/preview-pane";
import { historyShortcut } from "@/lib/web/editor/history";
import { hasUnsavedChanges } from "@/lib/web/editor/save-queue";
import { PAGE_CONFLICT_MESSAGE } from "@/lib/web/status";

const document: WebDocument = demoDocument("services", "Acme");
const idOf = (type: string, nth = 0) => document.sections.filter((s) => s.type === type)[nth]!.id;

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
  draft_document: document,
  draftVersion: 3,
  meta: null,
  everPublished: false,
  publishedRevisionId: null,
  previousPublishedRevisionId: null,
  previewToken: null,
};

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

const noop = () => {};

const panel = (doc: WebDocument = document, selectedId: string | null = null, disabled = false) =>
  renderToStaticMarkup(
    <SectionsPanel template="services" document={doc} selectedId={selectedId} disabled={disabled} onSelect={noop} onChange={noop} />,
  );

const topBar = (props: Partial<Parameters<typeof EditorTopBar>[0]> = {}) =>
  renderToStaticMarkup(
    <EditorTopBar
      pageId="page-1"
      name="Campaña primavera"
      saveState="saved"
      canUndo={false}
      canRedo={false}
      onUndo={noop}
      onRedo={noop}
      device="desktop"
      onDevice={noop}
      onLeave={noop}
      {...props}
    />,
  );

beforeEach(() => {
  state.page = { ...basePage };
  requireUser.mockResolvedValue({ user: { id: "u1" }, profile: { id: "u1", role: "EMPLOYEE", can_manage_web: true } });
});

describe("sections panel", () => {
  it("lists every section with the template's names", () => {
    const html = panel();
    for (const name of ["Cabecera", "Portada", "Servicios", "Proceso", "Cifras de confianza", "Formulario de contacto", "Pie de página"]) {
      expect(html).toContain(name);
    }
  });

  it("disables the buttons that sectionActions forbids", () => {
    const html = panel();
    expect(isDisabled(html, "Subir Cabecera")).toBe(true);
    expect(isDisabled(html, "Eliminar Cabecera")).toBe(true);
    expect(isDisabled(html, "Ocultar Portada")).toBe(true);
    expect(isDisabled(html, "Subir Servicios")).toBe(true);
    expect(isDisabled(html, "Bajar Servicios")).toBe(false);
    expect(isDisabled(html, "Duplicar Servicios")).toBe(false);
    expect(isDisabled(html, "Duplicar Proceso")).toBe(true);
    expect(isDisabled(html, "Eliminar Proceso")).toBe(false);
    expect(isDisabled(html, "Bajar Pie de página")).toBe(true);
  });

  it("marks hidden sections and offers to show them", () => {
    const hidden = {
      ...document,
      sections: document.sections.map((s) => (s.type === "steps" ? { ...s, hidden: true } : s)),
    };
    const html = panel(hidden);
    expect(html).toContain("Oculta");
    expect(button(html, "Mostrar Proceso")).toBeDefined();
    expect(button(html, "Ocultar Proceso")).toBeUndefined();
  });

  it("numbers repeated section types in every name", () => {
    const cards = document.sections.find((s) => s.type === "cards")!;
    const at = document.sections.indexOf(cards);
    const doubled = { ...document, sections: document.sections.toSpliced(at + 1, 0, { ...cards, id: crypto.randomUUID(), hidden: true }) };
    const html = panel(doubled);
    for (const action of ["Subir", "Bajar", "Duplicar", "Ocultar", "Eliminar"]) {
      expect(button(html, `${action} Servicios`), action).toBeDefined();
    }
    for (const action of ["Subir", "Bajar", "Duplicar", "Mostrar", "Eliminar"]) {
      expect(button(html, `${action} Servicios 2`), action).toBeDefined();
    }
    expect(button(html, "Servicios")).toBeDefined();
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>Servicios 2<span/);
    // Types that appear once keep their plain name.
    expect(button(html, "Subir Proceso")).toBeDefined();
  });

  it("marks the selected section", () => {
    expect(panel(document, idOf("steps"))).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Proceso/);
  });

  it("offers Añadir sección, disabled while editing is locked", () => {
    expect(isDisabled(panel(), "Añadir sección")).toBe(false);
    const html = panel(document, null, true);
    expect(isDisabled(html, "Añadir sección")).toBe(true);
    expect(isDisabled(html, "Bajar Servicios")).toBe(true);
  });
});

describe("editor top bar", () => {
  it("links back to the page detail and shows the name", () => {
    const html = topBar();
    expect(html).toContain('href="/web-pages/page-1"');
    expect(html).toContain("Campaña primavera");
  });

  it("disables undo and redo when there is nothing to undo or redo", () => {
    let html = topBar();
    expect(isDisabled(html, "Deshacer")).toBe(true);
    expect(isDisabled(html, "Rehacer")).toBe(true);
    html = topBar({ canUndo: true });
    expect(isDisabled(html, "Deshacer")).toBe(false);
    expect(isDisabled(html, "Rehacer")).toBe(true);
    html = topBar({ canRedo: true });
    expect(isDisabled(html, "Rehacer")).toBe(false);
  });

  it("marks the current device", () => {
    expect(topBar({ device: "mobile" })).toMatch(/<button[^>]*aria-pressed="true"[^>]*>.*?Móvil/);
  });

  it("describes every save state", () => {
    expect(saveStateLabel("saved")).toBe("Guardado");
    expect(saveStateLabel("dirty")).toBe("Cambios sin guardar");
    expect(saveStateLabel("saving")).toBe("Guardando…");
    expect(saveStateLabel({ error: "Portada · Título: obligatorio." })).toBe("No se ha guardado: Portada · Título: obligatorio.");
    expect(saveStateLabel("conflict")).toBe("Guardado automático detenido");
    expect(topBar({ saveState: "saving" })).toContain("Guardando…");
  });

  it("offers Guardar versión, disabled without a handler (saving, conflict or locked editing)", () => {
    expect(isDisabled(topBar({ onSaveVersion: noop }), "Guardar versión")).toBe(false);
    expect(isDisabled(topBar(), "Guardar versión")).toBe(true);
  });

  it("links to the history", () => {
    expect(topBar()).toMatch(/<a[^>]*href="\/web-pages\/page-1\/history"[^>]*>.*?Historial<\/a>/);
  });

  it("shows the conflict banner with the server message and Recargar", () => {
    const html = renderToStaticMarkup(<ConflictBanner message={PAGE_CONFLICT_MESSAGE} reloading={false} onReload={noop} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain(PAGE_CONFLICT_MESSAGE);
    expect(isDisabled(html, "Recargar")).toBe(false);
  });
});

describe("editor helpers", () => {
  it("builds the cache-busting preview URL with the selected anchor", () => {
    expect(draftPreviewSrc("page-1", 4, null)).toBe("/web-render/draft/page-1?v=4");
    expect(draftPreviewSrc("page-1", 4, "faq-2")).toBe("/web-render/draft/page-1?v=4#faq-2");
  });

  it("maps Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z outside text inputs", () => {
    const key = (init: Partial<Parameters<typeof historyShortcut>[0]>) =>
      historyShortcut({ key: "z", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: null, dialogOpen: false, ...init });
    expect(key({ ctrlKey: true })).toBe("undo");
    expect(key({ metaKey: true })).toBe("undo");
    expect(key({ ctrlKey: true, shiftKey: true, key: "Z" })).toBe("redo");
    expect(key({})).toBeNull();
    expect(key({ ctrlKey: true, key: "y" })).toBeNull();
    expect(key({ ctrlKey: true, altKey: true })).toBeNull();
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
      expect(key({ ctrlKey: true, target: { tagName } })).toBeNull();
    }
    expect(key({ ctrlKey: true, target: { tagName: "DIV", isContentEditable: true } })).toBeNull();
    expect(key({ ctrlKey: true, target: { tagName: "BUTTON" } })).toBe("undo");
  });

  it("warns before leaving only while changes are pending", () => {
    expect(hasUnsavedChanges("dirty")).toBe(true);
    expect(hasUnsavedChanges("saving")).toBe(true);
    expect(hasUnsavedChanges({ error: "x" })).toBe(true);
    expect(hasUnsavedChanges("saved")).toBe(false);
    expect(hasUnsavedChanges("conflict")).toBe(false);
  });
});

describe("edit page", () => {
  const render = async (section?: string | string[]) =>
    renderToStaticMarkup(
      await EditWebPagePage({ params: Promise.resolve({ id: "page-1" }), searchParams: Promise.resolve({ section }) }),
    );

  it("renders the editor with sections, toolbar and the draft preview", async () => {
    const html = await render();
    expect(html).toContain("Campaña primavera");
    expect(html).toContain("Servicios");
    expect(html).toContain("Guardado");
    expect(isDisabled(html, "Deshacer")).toBe(true);
    expect(html).toContain('src="/web-render/draft/page-1?v=3"');
    expect(html).not.toContain(PAGE_CONFLICT_MESSAGE);
  });

  it("selects the section of ?section= and edits its properties", async () => {
    const html = await render(idOf("steps"));
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Proceso/);
    expect(html).not.toContain("Selecciona una sección para editar su contenido.");
  });

  it("selects nothing for an unknown ?section=", async () => {
    for (const section of [undefined, "missing", ["a", "b"]]) {
      const html = await render(section);
      expect(html, String(section)).toContain("Selecciona una sección para editar su contenido.");
      expect(html, String(section)).not.toMatch(/<button[^>]*aria-pressed="true"[^>]*>(Cabecera|Portada|Servicios|Proceso)/);
    }
  });

  it("enables Guardar versión on a saved draft", async () => {
    expect(isDisabled(await render(), "Guardar versión")).toBe(false);
  });

  it("shows the parent breadcrumbs as plain text, so leaving goes through the top bar", async () => {
    const html = await render();
    const nav = html.match(/<nav aria-label="Migas de pan".*?<\/nav>/)?.[0];
    expect(nav).toBeDefined();
    expect(nav).toContain("Páginas web");
    expect(nav).toContain("Campaña primavera");
    expect(nav).not.toContain("<a");
  });

  it("returns not found for an archived page", async () => {
    state.page = { ...basePage, status: "archived" };
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("returns not found for a missing page", async () => {
    state.page = null;
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("redirects users without the web permission", async () => {
    requireUser.mockResolvedValue({ user: { id: "u1" }, profile: { id: "u1", role: "EMPLOYEE", can_manage_web: false } });
    await expect(render()).rejects.toThrow("NEXT_REDIRECT /dashboard");
  });

  it("explains a stored draft that is not valid instead of opening the editor", async () => {
    state.page = { ...basePage, draft_document: { sections: "x" } };
    const html = await render();
    expect(html).toContain("El contenido de la landing no es válido.");
    expect(button(html, "Deshacer")).toBeUndefined();
  });
});
