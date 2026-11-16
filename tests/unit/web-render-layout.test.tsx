import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const requireWebPermission = vi.fn();
vi.mock("@/lib/web/permissions", () => ({ requireWebPermission: () => requireWebPermission() }));

import WebRenderLayout from "@/app/web-render/layout";

beforeEach(() => {
  requireWebPermission.mockReset();
});

describe("web-render layout", () => {
  it("renders the children for users with the web permission", async () => {
    requireWebPermission.mockResolvedValue({});
    await expect(WebRenderLayout({ children: "page" })).resolves.toBe("page");
  });

  it("propagates the redirect for users without it", async () => {
    requireWebPermission.mockImplementation(async () => {
      throw new Error("redirect:/dashboard");
    });
    await expect(WebRenderLayout({ children: "page" })).rejects.toThrow("redirect:/dashboard");
  });
});
