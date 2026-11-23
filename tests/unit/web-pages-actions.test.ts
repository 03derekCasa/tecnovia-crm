import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { requireUser, rpc, rpcResult, from, pageResult, revalidatePath } = vi.hoisted(() => {
  const rpcResult = { data: "page-1" as unknown, error: null as { code?: string; message: string } | null };
  const pageResult = { data: null as Record<string, unknown> | null, error: null };
  const from = vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => pageResult }) }) }));
  return { requireUser: vi.fn(), rpc: vi.fn(async () => rpcResult), rpcResult, from, pageResult, revalidatePath: vi.fn() };
});

vi.mock("@/lib/auth", () => ({ requireUser }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ rpc, from }) }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "crm.example.com" }) }));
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
  saveDraftAction,
  unpublishWebPageAction,
  updateWebPageSettingsAction,
} from "@/app/(crm)/web-pages/actions";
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

  it("passes the conflict message through", async () => {
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    const result = await updateWebPageSettingsAction(PAGE_ID, 3, { meta: validMeta, slug: "reformas-primavera" });
    expect(result).toEqual({ ok: false, message: CONFLICT });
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

  it("passes the RPC error through", async () => {
    asAdmin();
    pageResult.data = pageRow(servicesDocument(validMeta));
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    const result = await publishWebPageAction(PAGE_ID, 4);
    expect(result).toEqual({ ok: false, message: CONFLICT });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses a stale expected version before running the checks", async () => {
    asAdmin();
    pageResult.data = pageRow(servicesDocument({ ...validMeta, privacyUrl: "" }));
    const result = await publishWebPageAction(PAGE_ID, 3);
    expect(result).toEqual({ ok: false, message: CONFLICT });
    expect(rpc).not.toHaveBeenCalled();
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

  it("passes the conflict message through", async () => {
    pageResult.data = pageRow(draft());
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    const result = await saveDraftAction(PAGE_ID, 4, draft());
    expect(result).toEqual({ ok: false, message: CONFLICT });
    expect(revalidatePath).not.toHaveBeenCalled();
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

  it("passes the conflict message through", async () => {
    rpcResult.data = null;
    rpcResult.error = { code: "P0001", message: CONFLICT };
    const result = await changeDesignAction(PAGE_ID, 4, {
      template: "product",
      palette: "corporate_blue",
      document: productDraft(),
    });
    expect(result).toEqual({ ok: false, message: CONFLICT });
  });
});
