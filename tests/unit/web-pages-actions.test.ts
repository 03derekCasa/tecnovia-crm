import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { requireUser, rpc, rpcResult, lastChangeResult, from, pageResult, revisionResult, revalidatePath } = vi.hoisted(() => {
  type Result = { data: unknown; error: { code?: string; message: string } | null };
  // PostgREST builders: chainable filters and modifiers, awaitable directly or through maybeSingle.
  type Query = PromiseLike<Result> & { eq: () => Query; abortSignal: () => Query; maybeSingle: () => Promise<Result> };
  const query = (result: Result): Query => {
    const builder: Query = {
      eq: () => builder,
      abortSignal: () => builder,
      maybeSingle: async () => result,
      then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
    };
    return builder;
  };
  const rpcResult: Result = { data: "page-1", error: null };
  const lastChangeResult: Result = { data: null, error: null };
  const pageResult: Result = { data: null, error: null };
  const revisionResult: Result = { data: null, error: null };
  const from = vi.fn((table: string) => ({
    select: () => query(table === "web_page_revisions" ? revisionResult : pageResult),
  }));
  const rpc = vi.fn((name: string, _args?: unknown) => query(name === "web_page_last_change" ? lastChangeResult : rpcResult));
  return { requireUser: vi.fn(), rpc, rpcResult, lastChangeResult, from, pageResult, revisionResult, revalidatePath: vi.fn() };
});

vi.mock("@/lib/auth", () => ({ requireUser }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ rpc, from }) }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "crm.example.com" }) }));
// Pass-through spy: the restore tests check which template the images are reframed for.
vi.mock("@/lib/services/web/media-publish", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/services/web/media-publish")>();
  return { ...actual, adaptImagesToTemplate: vi.fn(actual.adaptImagesToTemplate) };
});
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
}));

import {
  changeDesignAction,
  createPreviewLinkAction,
  createWebPageAction,
  publishWebPageAction,
  restoreRevisionAction,
  rollbackPublishAction,
  saveDraftAction,
  saveRevisionAction,
  unpublishWebPageAction,
  updateWebPageSettingsAction,
} from "@/app/(crm)/web-pages/actions";
import { adaptImagesToTemplate } from "@/lib/services/web/media-publish";
import { demoDocument } from "@/lib/web/demo-content";
import type { WebDocument } from "@/lib/web/document";

const valid = {
  internalName: "Campaña primavera",
  publicName: "Reformas Primavera",
  objective: "Captar solicitudes de presupuesto",
  campaign: "primavera-2027",
  slug: "reformas-primavera",
  template: "services",
  palette: "natural_earth",
} as const;

const asEmployee = (canManageWeb: boolean) =>
  requireUser.mockResolvedValue({ user: { id: "u1" }, profile: { id: "u1", role: "EMPLOYEE", can_manage_web: canManageWeb } });
const asAdmin = () =>
  requireUser.mockResolvedValue({ user: { id: "u1" }, profile: { id: "u1", role: "ADMIN", can_manage_web: false } });

const PAGE_ID = "6f1c2b9e-3d4a-4b5c-8d7e-9f0a1b2c3d4e";
const CONFLICT = "Otra persona ha modificado esta landing. Recarga para ver los cambios.";
const validMeta = {
  seoTitle: "Reformas Primavera",
  seoDescription: "Reformas integrales en primavera",
  ogImage: { media: null, crop: null },
  favicon: { media: null, crop: null },
  privacyUrl: "https://example.com/privacidad",
};
const pageRow = (draftDocument: unknown) => ({
  id: PAGE_ID,
  internal_name: "Campaña primavera",
  public_name: "Reformas Primavera",
  slug: "reformas-primavera",
  template: "services",
  palette: "natural_earth",
  status: "draft",
  updated_at: "2026-11-17T10:00:00Z",
  objective: null,
  campaign: null,
  created_at: "2026-11-17T10:00:00Z",
  draft_document: draftDocument,
  draft_version: 4,
  preview_token: null,
  published_revision_id: null,
  previous_published_revision_id: null,
});
const servicesDocument = (meta: object) => ({ ...demoDocument("services", "Reformas Primavera"), meta });

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  asEmployee(true);
  rpcResult.data = "page-1";
  rpcResult.error = null;
  pageResult.data = null;
  revisionResult.data = null;
  lastChangeResult.data = null;
});

describe("createWebPageAction", () => {
  it("rejects invalid slugs with a Spanish field error", async () => {
    const result = await createWebPageAction({ ...valid, slug: "Reformas Primavera!" });
    expect(result).toEqual({
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: { slug: "Solo minúsculas, números y guiones simples entre palabras" },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps the duplicate slug error to the slug field", async () => {
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: "Ya existe una landing con ese slug" };
    const result = await createWebPageAction(valid);
    expect(result).toEqual({
      ok: false,
      message: "Ya existe una landing con ese slug",
      fieldErrors: { slug: "Ya existe una landing con ese slug" },
    });
  });

  it("creates with the demo document of the chosen template", async () => {
    const result = await createWebPageAction({ ...valid, internalName: "  Campaña primavera  " });
    expect(result).toEqual({ ok: true, message: "Borrador creado", data: { id: "page-1" } });
    // Section ids are random per document, so compare everything else.
    const withoutIds = (doc: WebDocument) => ({ ...doc, sections: doc.sections.map(({ id: _id, ...rest }) => rest) });
    const expected = demoDocument("services", "Reformas Primavera");
    expect(rpc).toHaveBeenCalledWith("create_web_page", {
      p_internal_name: "Campaña primavera",
      p_public_name: "Reformas Primavera",
      p_objective: "Captar solicitudes de presupuesto",
      p_campaign: "primavera-2027",
      p_slug: "reformas-primavera",
      p_template: "services",
      p_palette: "natural_earth",
      p_document: expect.objectContaining({ schemaVersion: expected.schemaVersion }),
    });
    const sent = (rpc.mock.calls[0] as unknown as [string, { p_document: WebDocument }])[1].p_document;
    expect(withoutIds(sent)).toEqual(withoutIds(expected));
  });

  it("refuses users without the web permission", async () => {
    asEmployee(false);
    await expect(createWebPageAction(valid)).rejects.toThrow("NEXT_REDIRECT /dashboard");
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("updateWebPageSettingsAction", () => {
  it("maps validation errors to field errors without calling the RPC", async () => {
    const result = await updateWebPageSettingsAction(PAGE_ID, 3, {
      meta: { ...validMeta, privacyUrl: "http://example.com" },
      slug: "Mal Slug",
    });
    expect(result).toEqual({
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: {
        "meta.privacyUrl": "La URL debe empezar por https://",
        slug: "Solo minúsculas, números y guiones simples entre palabras",
      },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("flags the conflict, with the generic message when the last editor is unknown", async () => {
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    const result = await updateWebPageSettingsAction(PAGE_ID, 3, { meta: validMeta, slug: "reformas-primavera" });
    expect(result).toEqual({ ok: false, message: CONFLICT, conflict: true });
  });

  it("maps the locked slug error to the slug field", async () => {
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: "El slug no se puede cambiar después de publicar." };
    const result = await updateWebPageSettingsAction(PAGE_ID, 3, { meta: validMeta, slug: "otra-direccion" });
    expect(result).toEqual({
      ok: false,
      message: "El slug no se puede cambiar después de publicar.",
      fieldErrors: { slug: "El slug no se puede cambiar después de publicar." },
    });
  });

  it("saves the settings and returns the new version", async () => {
    rpcResult.data = 4;
    const result = await updateWebPageSettingsAction(PAGE_ID, 3, { meta: validMeta, slug: " reformas-primavera " });
    expect(result).toEqual({ ok: true, message: "Ajustes guardados", data: { version: 4 } });
    expect(rpc).toHaveBeenCalledWith("update_web_page_settings", {
      p_page_id: PAGE_ID,
      p_expected_version: 3,
      p_meta: validMeta,
      p_slug: "reformas-primavera",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/web-pages");
    expect(revalidatePath).toHaveBeenCalledWith(`/web-pages/${PAGE_ID}`);
  });

  it("refuses users without the web permission", async () => {
    asEmployee(false);
    await expect(
      updateWebPageSettingsAction(PAGE_ID, 3, { meta: validMeta, slug: "reformas-primavera" }),
    ).rejects.toThrow("NEXT_REDIRECT /dashboard");
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("createPreviewLinkAction", () => {
  it("returns the configured site url with the preview token", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.tecnovia.example/");
    rpcResult.data = "a".repeat(64);
    const result = await createPreviewLinkAction(PAGE_ID);
    expect(result).toEqual({
      ok: true,
      message: "Enlace de vista previa creado",
      data: { url: `https://www.tecnovia.example/p/preview/${"a".repeat(64)}` },
    });
    expect(rpc).toHaveBeenCalledWith("create_web_page_preview_token", { p_page_id: PAGE_ID });
  });

  it("falls back to the request host", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    rpcResult.data = "tok";
    const result = await createPreviewLinkAction(PAGE_ID);
    expect(result).toMatchObject({ ok: true, data: { url: "https://crm.example.com/p/preview/tok" } });
  });

  it("refuses users without the web permission", async () => {
    asEmployee(false);
    await expect(createPreviewLinkAction(PAGE_ID)).rejects.toThrow("NEXT_REDIRECT /dashboard");
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("publishWebPageAction", () => {
  it("refuses a web editor who is not admin before any RPC call", async () => {
    asEmployee(true);
    await expect(publishWebPageAction(PAGE_ID, 4)).rejects.toThrow("NEXT_REDIRECT /dashboard");
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it("returns blocking issues and does not call the RPC", async () => {
    asAdmin();
    pageResult.data = pageRow(servicesDocument({ ...validMeta, privacyUrl: "" }));
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result).toEqual({
      ok: false,
      message: "Corrige los errores antes de publicar.",
      issues: [
        expect.objectContaining({
          level: "error",
          message: "Añade la URL de la política de privacidad para publicar el formulario.",
        }),
      ],
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("calls the RPC with the page id and expected version and revalidates the public paths", async () => {
    asAdmin();
    pageResult.data = pageRow(servicesDocument({ ...validMeta, seoDescription: "" }));
    rpcResult.data = "revision-1";
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result).toEqual({
      ok: true,
      message: "Landing publicada",
      data: { issues: [{ level: "warning", message: "Añade una descripción SEO." }] },
    });
    expect(rpc).toHaveBeenCalledWith("publish_web_page", { p_page_id: PAGE_ID, p_expected_version: 4 });
    expect(revalidatePath).toHaveBeenCalledWith("/p/reformas-primavera");
    expect(revalidatePath).toHaveBeenCalledWith("/sitemap.xml");
    expect(revalidatePath).toHaveBeenCalledWith("/web-pages");
    expect(revalidatePath).toHaveBeenCalledWith(`/web-pages/${PAGE_ID}`);
  });

  it("flags an RPC conflict", async () => {
    asAdmin();
    pageResult.data = pageRow(servicesDocument(validMeta));
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result).toEqual({ ok: false, message: CONFLICT, conflict: true });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses a stale expected version before running the checks", async () => {
    asAdmin();
    pageResult.data = pageRow(servicesDocument({ ...validMeta, privacyUrl: "" }));
    const result = await publishWebPageAction(PAGE_ID, 3);
    expect(result).toEqual({ ok: false, message: CONFLICT, conflict: true });
    // Only the last change is read, to name who edited the page.
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("web_page_last_change", { p_page_id: PAGE_ID });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("fails when the page does not exist", async () => {
    asAdmin();
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result).toEqual({ ok: false, message: "La landing no existe." });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("unpublishWebPageAction", () => {
  it("refuses a web editor who is not admin", async () => {
    asEmployee(true);
    await expect(unpublishWebPageAction(PAGE_ID)).rejects.toThrow("NEXT_REDIRECT /dashboard");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("unpublishes and revalidates the public paths", async () => {
    asAdmin();
    pageResult.data = pageRow({});
    rpcResult.data = null;
    const result = await unpublishWebPageAction(PAGE_ID);
    expect(result).toEqual({ ok: true, message: "Landing despublicada" });
    expect(rpc).toHaveBeenCalledWith("unpublish_web_page", { p_page_id: PAGE_ID });
    expect(revalidatePath).toHaveBeenCalledWith("/p/reformas-primavera");
    expect(revalidatePath).toHaveBeenCalledWith("/sitemap.xml");
    expect(revalidatePath).toHaveBeenCalledWith("/web-pages");
    expect(revalidatePath).toHaveBeenCalledWith(`/web-pages/${PAGE_ID}`);
  });
});

describe("saveDraftAction", () => {
  const draft = () => servicesDocument(validMeta);

  it("refuses users without the web permission", async () => {
    asEmployee(false);
    await expect(saveDraftAction(PAGE_ID, 4, draft())).rejects.toThrow("NEXT_REDIRECT /dashboard");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses an invalid document without calling the RPC", async () => {
    pageResult.data = pageRow(draft());
    const document = draft();
    const sections = document.sections.map((s) => (s.type === "hero" ? { ...s, title: "x".repeat(121) } : s));
    const result = await saveDraftAction(PAGE_ID, 4, { ...document, sections });
    expect(result).toEqual({ ok: false, message: "Portada · Título: máximo 120 caracteres." });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a link to a missing section with the first issue as message", async () => {
    pageResult.data = pageRow(draft());
    const document = draft();
    const sections = document.sections.map((s) =>
      s.type === "hero" ? { ...s, primaryCta: { label: "Ir", href: "#plans" } } : s,
    );
    const result = await saveDraftAction(PAGE_ID, 4, { ...document, sections });
    expect(result).toEqual({
      ok: false,
      message: 'El enlace "#plans" de la sección "Portada" no es válido o apunta a una sección que no existe.',
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("flags the conflict, with the generic message when the last editor is unknown", async () => {
    pageResult.data = pageRow(draft());
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    const result = await saveDraftAction(PAGE_ID, 4, draft());
    expect(result).toEqual({ ok: false, message: CONFLICT, conflict: true });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("names the last editor in the conflict message", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-23T15:00:00Z"));
    try {
      pageResult.data = pageRow(draft());
      rpcResult.data = null;
      rpcResult.error = { code: "P0001", message: CONFLICT };
      lastChangeResult.data = { author_name: "Ana López", updated_at: "2026-11-23T09:05:00Z" };
      const result = await saveDraftAction(PAGE_ID, 4, draft());
      expect(result).toEqual({
        ok: false,
        message: "Ana López ha modificado esta landing a las 10:05. Recarga para ver los cambios.",
        conflict: true,
      });
      expect(rpc).toHaveBeenCalledWith("web_page_last_change", { p_page_id: PAGE_ID });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the generic conflict message when the last change cannot be read", async () => {
    pageResult.data = pageRow(draft());
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    lastChangeResult.error = { message: "timeout" };
    try {
      const result = await saveDraftAction(PAGE_ID, 4, draft());
      expect(result).toEqual({ ok: false, message: CONFLICT, conflict: true });
    } finally {
      lastChangeResult.error = null;
    }
  });

  it("saves the document and returns the new version", async () => {
    pageResult.data = pageRow(draft());
    rpcResult.data = 5;
    const document = draft();
    const result = await saveDraftAction(PAGE_ID, 4, document);
    expect(result).toEqual({ ok: true, message: "Borrador guardado", data: { version: 5 } });
    expect(rpc).toHaveBeenCalledWith("save_web_page_draft", {
      p_page_id: PAGE_ID,
      p_expected_version: 4,
      p_document: document,
    });
    expect(revalidatePath).toHaveBeenCalledTimes(1);
    expect(revalidatePath).toHaveBeenCalledWith(`/web-pages/${PAGE_ID}`);
  });

  it("fails when the page does not exist", async () => {
    const result = await saveDraftAction(PAGE_ID, 4, draft());
    expect(result).toEqual({ ok: false, message: "La landing no existe." });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("changeDesignAction", () => {
  const productDraft = () => ({ ...demoDocument("product", "Reformas Primavera"), meta: validMeta });

  it("refuses users without the web permission", async () => {
    asEmployee(false);
    await expect(
      changeDesignAction(PAGE_ID, 4, { template: "product", palette: "corporate_blue", document: productDraft() }),
    ).rejects.toThrow("NEXT_REDIRECT /dashboard");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a document that does not fit the new template without calling the RPC", async () => {
    const result = await changeDesignAction(PAGE_ID, 4, {
      template: "product",
      palette: "corporate_blue",
      document: servicesDocument(validMeta),
    });
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining("no admite la sección") });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses an unknown template without calling the RPC", async () => {
    const result = await changeDesignAction(PAGE_ID, 4, {
      template: "blog" as never,
      palette: "corporate_blue",
      document: productDraft(),
    });
    expect(result).toEqual({
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: { template: "Elige una plantilla" },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("calls the RPC with template, palette and document and returns the new version", async () => {
    rpcResult.data = 5;
    const document = productDraft();
    const result = await changeDesignAction(PAGE_ID, 4, { template: "product", palette: "corporate_blue", document });
    // No uploaded images to reframe: the editor keeps its document.
    expect(result).toEqual({ ok: true, message: "Diseño actualizado", data: { version: 5 } });
    expect(rpc).toHaveBeenCalledWith("change_web_page_design", {
      p_page_id: PAGE_ID,
      p_expected_version: 4,
      p_template: "product",
      p_palette: "corporate_blue",
      p_document: document,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/web-pages");
    expect(revalidatePath).toHaveBeenCalledWith(`/web-pages/${PAGE_ID}`);
  });

  it("flags the conflict, with the generic message when the last editor is unknown", async () => {
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    const result = await changeDesignAction(PAGE_ID, 4, {
      template: "product",
      palette: "corporate_blue",
      document: productDraft(),
    });
    expect(result).toEqual({ ok: false, message: CONFLICT, conflict: true });
  });
});

describe("saveRevisionAction", () => {
  it("refuses users without the web permission", async () => {
    asEmployee(false);
    await expect(saveRevisionAction(PAGE_ID, 4)).rejects.toThrow("NEXT_REDIRECT /dashboard");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("saves a version of the draft for a web editor", async () => {
    rpcResult.data = "revision-9";
    const result = await saveRevisionAction(PAGE_ID, 4);
    expect(result).toEqual({ ok: true, message: "Versión guardada", data: { revisionId: "revision-9" } });
    expect(rpc).toHaveBeenCalledWith("save_web_page_revision", { p_page_id: PAGE_ID, p_expected_version: 4 });
    expect(revalidatePath).toHaveBeenCalledWith(`/web-pages/${PAGE_ID}`);
  });

  it("flags a version conflict", async () => {
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    expect(await saveRevisionAction(PAGE_ID, 4)).toEqual({ ok: false, message: CONFLICT, conflict: true });
  });
});

describe("restoreRevisionAction", () => {
  const REVISION_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const revisionRow = (document: unknown, pageId = PAGE_ID, template = "services") => ({
    id: REVISION_ID,
    page_id: pageId,
    document,
    template,
    palette: "corporate_blue",
  });

  it("requires the publish permission", async () => {
    asEmployee(true);
    await expect(restoreRevisionAction(PAGE_ID, REVISION_ID, 4)).rejects.toThrow("NEXT_REDIRECT /dashboard");
    expect(from).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a revision of another page", async () => {
    asAdmin();
    revisionResult.data = revisionRow(servicesDocument(validMeta), "11111111-2222-4333-8444-555555555555");
    const result = await restoreRevisionAction(PAGE_ID, REVISION_ID, 4);
    expect(result).toEqual({ ok: false, message: "La versión no pertenece a esta landing." });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a missing revision", async () => {
    asAdmin();
    const result = await restoreRevisionAction(PAGE_ID, REVISION_ID, 4);
    expect(result).toEqual({ ok: false, message: "La versión no pertenece a esta landing." });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses a revision whose content is no longer valid", async () => {
    asAdmin();
    revisionResult.data = revisionRow({ schemaVersion: 1, meta: validMeta, sections: [{ type: "unknown" }] });
    const result = await restoreRevisionAction(PAGE_ID, REVISION_ID, 4);
    expect(result).toEqual({
      ok: false,
      message: "Esta versión no se puede restaurar porque su contenido ya no es válido.",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("restores the normalized document and returns the new draft version", async () => {
    asAdmin();
    const stored = servicesDocument({ ...validMeta, seoTitle: "t".repeat(80) });
    revisionResult.data = revisionRow(stored);
    rpcResult.data = 7;
    const result = await restoreRevisionAction(PAGE_ID, REVISION_ID, 4);
    expect(result).toEqual({ ok: true, message: "Versión restaurada en el borrador", data: { version: 7 } });
    expect(rpc).toHaveBeenCalledWith("restore_web_page_revision", {
      p_page_id: PAGE_ID,
      p_revision_id: REVISION_ID,
      p_expected_version: 4,
      p_document: { ...stored, meta: { ...stored.meta, seoTitle: "t".repeat(70) } },
    });
    expect(revalidatePath).toHaveBeenCalledWith("/web-pages");
    expect(revalidatePath).toHaveBeenCalledWith(`/web-pages/${PAGE_ID}`);
  });

  it("uses the revision template, not the page's current one, for images and the section check", async () => {
    asAdmin();
    // The page is a services landing now; the revision was a product one.
    pageResult.data = pageRow(servicesDocument(validMeta));
    const stored = { ...demoDocument("product", "Reformas Primavera"), meta: validMeta };
    revisionResult.data = revisionRow(stored, PAGE_ID, "product");
    rpcResult.data = 8;
    const result = await restoreRevisionAction(PAGE_ID, REVISION_ID, 4);
    expect(result).toEqual({ ok: true, message: "Versión restaurada en el borrador", data: { version: 8 } });
    expect(adaptImagesToTemplate).toHaveBeenCalledWith(PAGE_ID, stored, "product");
    // The RPC takes template and palette from the stored revision; it gets the document checked against them.
    expect(rpc).toHaveBeenCalledWith("restore_web_page_revision", {
      p_page_id: PAGE_ID,
      p_revision_id: REVISION_ID,
      p_expected_version: 4,
      p_document: stored,
    });
  });

  it("checks the sections against the revision template", async () => {
    asAdmin();
    pageResult.data = pageRow(servicesDocument(validMeta));
    // A services document stored under the product template does not fit it.
    revisionResult.data = revisionRow(servicesDocument(validMeta), PAGE_ID, "product");
    const result = await restoreRevisionAction(PAGE_ID, REVISION_ID, 4);
    expect(result).toEqual({
      ok: false,
      message: "Esta versión no se puede restaurar porque su contenido ya no es válido.",
    });
    expect(adaptImagesToTemplate).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("flags a version conflict", async () => {
    asAdmin();
    revisionResult.data = revisionRow(servicesDocument(validMeta));
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    const result = await restoreRevisionAction(PAGE_ID, REVISION_ID, 4);
    expect(result).toEqual({ ok: false, message: CONFLICT, conflict: true });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("rollbackPublishAction", () => {
  it("requires the publish permission", async () => {
    asEmployee(true);
    await expect(rollbackPublishAction(PAGE_ID)).rejects.toThrow("NEXT_REDIRECT /dashboard");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rolls back and revalidates the public paths", async () => {
    asAdmin();
    pageResult.data = pageRow({});
    rpcResult.data = "revision-1";
    const result = await rollbackPublishAction(PAGE_ID);
    expect(result).toEqual({ ok: true, message: "Landing devuelta a la versión publicada anterior" });
    expect(rpc).toHaveBeenCalledWith("rollback_web_page_publish", { p_page_id: PAGE_ID });
    expect(revalidatePath).toHaveBeenCalledWith("/p/reformas-primavera");
    expect(revalidatePath).toHaveBeenCalledWith("/sitemap.xml");
    expect(revalidatePath).toHaveBeenCalledWith(`/web-pages/${PAGE_ID}`);
  });

  const PREVIOUS_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
  const withPrevious = () => ({ ...pageRow({}), status: "published", previous_published_revision_id: PREVIOUS_ID });
  const previousRevision = (document: unknown) => ({
    id: PREVIOUS_ID,
    page_id: PAGE_ID,
    document,
    template: "services",
    palette: "natural_earth",
    company_name: null,
  });

  it("rolls back to a previous published revision whose document is valid", async () => {
    asAdmin();
    pageResult.data = withPrevious();
    revisionResult.data = previousRevision(servicesDocument(validMeta));
    rpcResult.data = PREVIOUS_ID;
    const result = await rollbackPublishAction(PAGE_ID);
    expect(result).toEqual({ ok: true, message: "Landing devuelta a la versión publicada anterior" });
    expect(rpc).toHaveBeenCalledWith("rollback_web_page_publish", { p_page_id: PAGE_ID });
  });

  it("refuses when the previous published revision no longer passes the document schema", async () => {
    asAdmin();
    pageResult.data = withPrevious();
    revisionResult.data = previousRevision({ schemaVersion: 1, meta: validMeta, sections: [{ type: "unknown" }] });
    const result = await rollbackPublishAction(PAGE_ID);
    expect(result).toEqual({
      ok: false,
      message: "La versión publicada anterior no es válida y no se puede volver a ella.",
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses when the previous published revision cannot be read", async () => {
    asAdmin();
    pageResult.data = withPrevious();
    const result = await rollbackPublishAction(PAGE_ID);
    expect(result).toEqual({
      ok: false,
      message: "La versión publicada anterior no es válida y no se puede volver a ella.",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("passes the RPC error through", async () => {
    asAdmin();
    pageResult.data = pageRow({});
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: "No hay una versión publicada anterior." };
    const result = await rollbackPublishAction(PAGE_ID);
    expect(result).toEqual({ ok: false, message: "No hay una versión publicada anterior." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
