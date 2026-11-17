import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { requireUser, rpc, rpcResult } = vi.hoisted(() => {
  const rpcResult = { data: "page-1" as string | null, error: null as { code?: string; message: string } | null };
  return { requireUser: vi.fn(), rpc: vi.fn(async () => rpcResult), rpcResult };
});

vi.mock("@/lib/auth", () => ({ requireUser }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
}));

import { createWebPageAction } from "@/app/(crm)/web-pages/actions";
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

beforeEach(() => {
  vi.clearAllMocks();
  asEmployee(true);
  rpcResult.data = "page-1";
  rpcResult.error = null;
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
