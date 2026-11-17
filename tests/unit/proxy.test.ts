import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

type CookieAdapter = {
  getAll: () => { name: string; value: string }[] | null;
  setAll: (
    cookies: { name: string; value: string; options: Record<string, unknown> }[],
    headers: Record<string, string>
  ) => void;
};

const getUser = vi.fn();
const createServerClient = vi.fn();

vi.mock("@supabase/ssr", () => ({
  createServerClient: (...args: unknown[]) => createServerClient(...args),
}));

import { config, proxy } from "@/proxy";

let adapter: CookieAdapter;

beforeEach(() => {
  getUser.mockReset();
  createServerClient.mockReset();
  createServerClient.mockImplementation((_url, _key, options: { cookies: CookieAdapter }) => {
    adapter = options.cookies;
    return { auth: { getUser } };
  });
});

describe("proxy", () => {
  it("redirects signed-out users to login with redirectTo", async () => {
    getUser.mockResolvedValue({ data: { user: null } });

    const response = await proxy(new NextRequest("http://localhost/sales/quotes"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/login?redirectTo=%2Fsales%2Fquotes");
  });

  it("keeps cleared session cookies on the login redirect", async () => {
    getUser.mockImplementation(async () => {
      adapter.setAll([{ name: "sb-token", value: "", options: { maxAge: 0 } }], {
        "Cache-Control": "private, no-store",
      });
      return { data: { user: null } };
    });

    const response = await proxy(new NextRequest("http://localhost/sales/quotes"));

    expect(response.status).toBe(307);
    expect(response.cookies.get("sb-token")?.value).toBe("");
    expect(response.cookies.get("sb-token")?.maxAge).toBe(0);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("lets signed-in users through and forwards refreshed cookies", async () => {
    getUser.mockImplementation(async () => {
      adapter.setAll([{ name: "sb-token", value: "new", options: {} }], {
        "Cache-Control": "private, no-store",
      });
      return { data: { user: { id: "u1" } } };
    });

    const response = await proxy(new NextRequest("http://localhost/sales/quotes"));

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    // Browser receives the refreshed cookie.
    expect(response.cookies.get("sb-token")?.value).toBe("new");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    // Server Components of the same request see it too.
    expect(response.headers.get("x-middleware-override-headers")).toContain("cookie");
    expect(response.headers.get("x-middleware-request-cookie")).toContain("sb-token=new");
  });

  it("protects the landing render routes", async () => {
    getUser.mockResolvedValue({ data: { user: null } });

    const response = await proxy(new NextRequest("http://localhost/web-render/demo/services/corporate_blue"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost/login?redirectTo=%2Fweb-render%2Fdemo%2Fservices%2Fcorporate_blue",
    );
    expect(config.matcher).toContain("/web-render/:path*");
  });

  it("protects the web pages module", async () => {
    getUser.mockResolvedValue({ data: { user: null } });

    const response = await proxy(new NextRequest("http://localhost/web-pages/abc"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost/login?redirectTo=%2Fweb-pages%2Fabc");
    expect(config.matcher).toContain("/web-pages/:path*");
  });

  it("skips public routes", async () => {
    const response = await proxy(new NextRequest("http://localhost/login"));

    expect(createServerClient).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
  });
});
