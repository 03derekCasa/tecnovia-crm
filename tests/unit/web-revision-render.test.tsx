import { beforeEach, describe, expect, it, vi } from "vitest";
import { demoDocument } from "@/lib/web/demo-content";

vi.mock("server-only", () => ({}));

const { state, getCompanyName } = vi.hoisted(() => ({
  state: { revision: null as unknown },
  getCompanyName: vi.fn(async () => "Empresa actual"),
}));

vi.mock("@/lib/services/web/pages", () => ({
  getWebPageRevision: vi.fn(async () => state.revision),
  getCompanyName,
}));
vi.mock("@/lib/services/web/media-resolvers", () => ({ createDraftMediaResolver: vi.fn(async () => () => null) }));
vi.mock("@/components/web/landing", () => ({ Landing: vi.fn(() => null) }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

import RevisionLandingPage from "@/app/web-render/revision/[revisionId]/page";

const REVISION_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const revision = (companyName: string | null) => ({
  id: REVISION_ID,
  pageId: "page-1",
  document: demoDocument("services", "Reformas Primavera"),
  template: "services",
  palette: "corporate_blue",
  companyName,
});
const companyNameOf = async () => {
  const element = await RevisionLandingPage({ params: Promise.resolve({ revisionId: REVISION_ID }) });
  return (element.props as { companyName: string }).companyName;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("revision render route", () => {
  it("renders a published revision with the company name stored when it was published", async () => {
    state.revision = revision("Empresa de entonces");
    expect(await companyNameOf()).toBe("Empresa de entonces");
    expect(getCompanyName).not.toHaveBeenCalled();
  });

  it("falls back to the current company name when the revision stored none", async () => {
    state.revision = revision(null);
    expect(await companyNameOf()).toBe("Empresa actual");
  });

  it("is not found for a missing revision", async () => {
    state.revision = null;
    await expect(companyNameOf()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
