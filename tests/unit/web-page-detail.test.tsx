import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ScaledFrame } from "@/app/(crm)/web-pages/scaled-frame";
import type { WebPageDetail } from "@/lib/services/web/pages";

vi.mock("server-only", () => ({}));
const page: WebPageDetail = {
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
  previewToken: null,
};
vi.mock("@/lib/services/web/pages", () => ({ getWebPage: vi.fn(async () => page) }));

import WebPageDetailPage from "@/app/(crm)/web-pages/[id]/page";

const render = async (device?: string) =>
  renderToStaticMarkup(
    await WebPageDetailPage({ params: Promise.resolve({ id: "page-1" }), searchParams: Promise.resolve({ device }) }),
  );

describe("web page detail", () => {
  it("previews the requested device", async () => {
    expect(await render("mobile")).toContain("width:390px");
  });

  it("falls back to desktop for unknown or inherited object keys", async () => {
    for (const device of [undefined, "watch", "toString", "constructor", "__proto__"]) {
      expect(await render(device), String(device)).toContain("width:1280px");
    }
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
