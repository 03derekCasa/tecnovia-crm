import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { tables, insert, processPublicRequest } = vi.hoisted(() => ({
  tables: {} as Record<string, unknown>,
  insert: vi.fn(),
  processPublicRequest: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.abortSignal = () => q;
      q.maybeSingle = async () => ({ data: tables[table] ?? null, error: null });
      q.insert = (row: unknown) => ({ abortSignal: () => insert(table, row) });
      return q;
    },
  }),
}));
vi.mock("@/lib/services/leadIntake", () => ({ processPublicRequest }));

import { getWebFormTarget, submitWebForm, type WebFormTarget } from "@/lib/services/web/forms";

const ID = "11111111-1111-4111-8111-111111111111";
const PAGE = {
  id: "page-1",
  public_name: "Campaña de otoño",
  status: "published",
  published_revision_id: "rev-1",
  campaign: "otono",
};
const meta = {
  seoTitle: "",
  seoDescription: "",
  ogImage: { media: null, crop: null },
  favicon: { media: null, crop: null },
  privacyUrl: "",
};
// hidden === null: a document without a form section.
const docWith = (hidden: boolean | null) => ({
  schemaVersion: 1,
  meta,
  sections: [
    { id: ID, type: "value", hidden: false, title: "t", text: "x", cta: null },
    ...(hidden === null
      ? []
      : [{ id: "22222222-2222-4222-8222-222222222222", type: "form", hidden, title: "f", text: "", submitLabel: "Enviar" }]),
  ],
});

beforeEach(() => {
  for (const key of Object.keys(tables)) delete tables[key];
  insert.mockReset().mockResolvedValue({ error: null });
  processPublicRequest.mockReset().mockResolvedValue({ request: { id: "req-1" } });
});

describe("getWebFormTarget", () => {
  it("returns null when there is no published page", async () => {
    expect(await getWebFormTarget("otono")).toBeNull();
  });

  it("returns null when the form section is hidden", async () => {
    tables.web_pages = PAGE;
    tables.web_page_revisions = { document: docWith(true), template: "campaign", palette: "natural_earth" };
    expect(await getWebFormTarget("otono")).toBeNull();
  });

  it("returns null when the document has no form section", async () => {
    tables.web_pages = PAGE;
    tables.web_page_revisions = { document: docWith(null), template: "campaign", palette: "natural_earth" };
    expect(await getWebFormTarget("otono")).toBeNull();
  });

  it("returns the target with the revision's template and palette", async () => {
    tables.web_pages = PAGE;
    tables.web_page_revisions = { document: docWith(false), template: "product", palette: "creative_pulse" };
    expect(await getWebFormTarget("otono")).toEqual({
      pageId: "page-1",
      revisionId: "rev-1",
      publicName: "Campaña de otoño",
      template: "product",
      palette: "creative_pulse",
      campaign: "otono",
    });
  });
});

describe("submitWebForm", () => {
  const target: WebFormTarget = {
    pageId: "page-1",
    revisionId: "rev-1",
    publicName: "Campaña de otoño",
    template: "campaign",
    palette: "natural_earth",
    campaign: "otono",
  };
  const input = {
    firstName: "Ana",
    lastName: "Pérez",
    email: "ana@example.com",
    phone: "",
    companyName: "",
    message: "Hola",
    consent: true,
    website: "",
  };

  it("files the request with the landing origin and records the submission", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(submitWebForm(target, input)).resolves.toEqual({ requestId: "req-1" });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect(processPublicRequest).toHaveBeenCalledWith(
      {
        firstName: "Ana",
        lastName: "Pérez",
        email: "ana@example.com",
        phone: "",
        companyName: "",
        message: "Hola",
        subject: "Landing: Campaña de otoño",
      },
      { source: "landing", sourceRef: "page-1" },
    );
    expect(insert).toHaveBeenCalledWith("web_form_submissions", {
      page_id: "page-1",
      revision_id: "rev-1",
      request_id: "req-1",
      template: "campaign",
      palette: "natural_earth",
      campaign: "otono",
    });
  });

  it("truncates the subject to 200 characters", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await submitWebForm({ ...target, publicName: "x".repeat(300) }, input);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect(processPublicRequest.mock.calls[0]![0].subject).toHaveLength(200);
  });

  it("logs and swallows a returned insert error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    insert.mockResolvedValue({
      error: { code: "23505", message: "boom", details: "Key (email)=(ana@example.com) already exists." },
    });
    await expect(submitWebForm(target, input)).resolves.toEqual({ requestId: "req-1" });
    // Never the details: they can quote the failing row.
    expect(spy).toHaveBeenCalledWith("Could not record web form submission", { code: "23505", message: "boom" });
    spy.mockRestore();
  });

  it("logs and swallows a thrown insert error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("boom");
    insert.mockRejectedValue(failure);
    await expect(submitWebForm(target, input)).resolves.toEqual({ requestId: "req-1" });
    expect(spy).toHaveBeenCalledWith("Could not record web form submission", { name: "Error", message: "boom" });
    spy.mockRestore();
  });

  it("propagates intake errors without recording a submission", async () => {
    processPublicRequest.mockRejectedValue(new Error("db down"));
    await expect(submitWebForm(target, input)).rejects.toThrow("db down");
    expect(insert).not.toHaveBeenCalled();
  });
});
