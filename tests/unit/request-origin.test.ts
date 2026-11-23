import { beforeEach, describe, expect, it, vi } from "vitest";

const { result, eq } = vi.hoisted(() => ({
  result: { current: { data: null, error: null } as { data: unknown; error: unknown } },
  eq: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requireAdmin: async () => undefined }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = (...args: unknown[]) => {
        eq(...args);
        return q;
      };
      q.abortSignal = () => q;
      q.maybeSingle = async () => result.current;
      return q;
    },
  }),
}));

import { getRequestLandingOrigin, requestOriginLabel } from "@/lib/services/requests";

describe("requestOriginLabel", () => {
  it("maps known sources and passes others through", () => {
    expect(requestOriginLabel("public_form")).toBe("Formulario web");
    expect(requestOriginLabel("landing")).toBe("Landing");
    expect(requestOriginLabel("email")).toBe("email");
  });
});

describe("getRequestLandingOrigin", () => {
  beforeEach(() => {
    result.current = { data: null, error: null };
    eq.mockClear();
  });

  it("maps a published page row", async () => {
    result.current = { data: { public_name: "Otoño", slug: "otono", status: "published" }, error: null };
    await expect(getRequestLandingOrigin("p1")).resolves.toEqual({ publicName: "Otoño", slug: "otono", published: true });
    expect(eq).toHaveBeenCalledWith("id", "p1");
  });

  it("flags a page that is not published", async () => {
    result.current = { data: { public_name: "Otoño", slug: "otono", status: "draft" }, error: null };
    await expect(getRequestLandingOrigin("p1")).resolves.toEqual({ publicName: "Otoño", slug: "otono", published: false });
  });

  it("returns null on error or missing row", async () => {
    result.current = { data: null, error: { message: "boom" } };
    await expect(getRequestLandingOrigin("p1")).resolves.toBeNull();
    result.current = { data: null, error: null };
    await expect(getRequestLandingOrigin("p1")).resolves.toBeNull();
  });
});
