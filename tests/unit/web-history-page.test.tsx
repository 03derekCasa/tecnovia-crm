import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listWebPageRevisions, type WebPageDetail, type WebPageRevision } from "@/lib/services/web/pages";

vi.mock("server-only", () => ({}));

const { state, requireUser } = vi.hoisted(() => ({
  state: { page: null as unknown as WebPageDetail | null, revisions: [] as WebPageRevision[] },
  requireUser: vi.fn(),
}));

vi.mock("@/lib/services/web/pages", () => ({
  getWebPage: vi.fn(async () => state.page),
  listWebPageRevisions: vi.fn(async () => state.revisions),
}));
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
vi.mock("@/app/(crm)/web-pages/actions", () => ({
  restoreRevisionAction: vi.fn(),
  rollbackPublishAction: vi.fn(),
}));

import HistoryPage from "@/app/(crm)/web-pages/[id]/history/page";

const basePage: WebPageDetail = {
  id: "page-1",
  internal_name: "Campaña primavera",
  public_name: "Reformas Primavera",
  slug: "reformas-primavera",
  template: "services",
  palette: "corporate_blue",
  status: "published",
  updated_at: "2026-11-16T10:00:00Z",
  objective: null,
  campaign: null,
  created_at: "2026-11-16T10:00:00Z",
  draft_document: {},
  draftVersion: 7,
  meta: null,
  everPublished: true,
  publishedRevisionId: "rev-3",
  previousPublishedRevisionId: "rev-2",
  previewToken: null,
};

const revisions: WebPageRevision[] = [
  { id: "rev-3", kind: "published", template: "services", palette: "corporate_blue", createdAt: "2026-11-16T10:30:00Z", authorName: "Ana Pérez" },
  { id: "rev-2", kind: "published", template: "services", palette: "corporate_blue", createdAt: "2026-11-10T09:00:00Z", authorName: null },
  { id: "rev-1", kind: "restored", template: "services", palette: "corporate_blue", createdAt: "2026-11-01T09:00:00Z", authorName: "Luis" },
];

const asRole = (role: "ADMIN" | "EMPLOYEE") =>
  requireUser.mockResolvedValue({ user: { id: "u1" }, profile: { id: "u1", role, can_manage_web: true } });

beforeEach(() => {
  vi.clearAllMocks();
  state.page = { ...basePage };
  state.revisions = revisions.map((r) => ({ ...r }));
  asRole("ADMIN");
});

const render = async () => renderToStaticMarkup(await HistoryPage({ params: Promise.resolve({ id: "page-1" }) }));
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => (m[1] ?? "").replace(/<[^>]+>/g, "").trim());
const rowOf = (html: string, id: string) => html.match(new RegExp(`<li[^>]*data-revision="${id}"[^>]*>.*?</li>`))?.[0] ?? "";

describe("web history page", () => {
  it("shows breadcrumbs, date, author with fallback, kind, template and palette", async () => {
    const html = await render();
    expect(html).toContain("Páginas web");
    expect(html).toContain("Campaña primavera");
    expect(html).toContain("Historial");
    const first = rowOf(html, "rev-3");
    expect(first).toContain("16/11/2026 11:30");
    expect(first).toContain("Ana Pérez");
    expect(first).toContain('>Publicada</span>');
    expect(first).toContain("Servicios profesionales");
    expect(first).toContain("Azul corporativo");
    expect(rowOf(html, "rev-2")).toContain("—");
    expect(rowOf(html, "rev-1")).toContain("Restaurada");
  });

  it("marks the current and previous published revisions on their own rows", async () => {
    const html = await render();
    expect(rowOf(html, "rev-3")).toContain("Publicada ahora");
    expect(rowOf(html, "rev-3")).not.toContain("Publicada anterior");
    expect(rowOf(html, "rev-2")).toContain("Publicada anterior");
    expect(rowOf(html, "rev-1")).not.toContain("Publicada ahora");
    expect(rowOf(html, "rev-1")).not.toContain("Publicada anterior");
  });

  it("labels the last published revision as such once the page is unpublished", async () => {
    state.page = { ...basePage, status: "unpublished" };
    const row = rowOf(await render(), "rev-3");
    expect(row).toContain("Última publicada");
    expect(row).not.toContain("Publicada ahora");
  });

  it("links Ver to the revision render in a new tab", async () => {
    const html = await render();
    expect(rowOf(html, "rev-2")).toMatch(
      /<a[^>]*href="\/web-render\/revision\/rev-2"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>.*?Ver<\/a>/,
    );
  });

  it("offers restore on every row and rollback to admins of a published page with a previous version", async () => {
    const list = buttons(await render());
    expect(list.filter((b) => b === "Restaurar en el borrador")).toHaveLength(3);
    expect(list).toContain("Volver a la versión publicada anterior");
  });

  it("hides rollback unless the page is published and has a previous published revision", async () => {
    state.page = { ...basePage, status: "unpublished" };
    expect(buttons(await render())).not.toContain("Volver a la versión publicada anterior");
    state.page = { ...basePage, previousPublishedRevisionId: null };
    expect(buttons(await render())).not.toContain("Volver a la versión publicada anterior");
  });

  it("shows no actions to a user with only the web flag", async () => {
    asRole("EMPLOYEE");
    const html = await render();
    expect(buttons(html)).not.toContain("Restaurar en el borrador");
    expect(buttons(html)).not.toContain("Volver a la versión publicada anterior");
    expect(html).toMatch(/<a href="\/web-render\/revision\/rev-3"[^>]*target="_blank"/);
  });

  it("shows the empty state", async () => {
    state.revisions = [];
    expect(await render()).toContain("Todavía no hay versiones.");
  });

  it("is not found for a missing page", async () => {
    state.page = null;
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("does not list revisions of a missing page, so a non-UUID id is not found instead of failing", async () => {
    state.page = null;
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(listWebPageRevisions).not.toHaveBeenCalled();
  });

  it("hides restore on an archived page", async () => {
    state.page = { ...basePage, status: "archived" };
    expect(buttons(await render())).not.toContain("Restaurar en el borrador");
  });
});
