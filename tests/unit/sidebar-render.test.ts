import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SalesPermissions } from "@/lib/sales/permissions";

vi.mock("next/navigation", () => ({ usePathname: () => "/sales/payments" }));

const ADMIN: SalesPermissions = { isAdmin: true, canSell: true, canViewCosts: true, canManageInvoices: true, canManageProducts: true };

describe("Sidebar", () => {
  it("marks only the active entry with aria-current in both the desktop panel and the mobile drawer", async () => {
    const { Sidebar } = await import("@/components/layout/sidebar");
    const html = renderToStaticMarkup(createElement(Sidebar, { role: "ADMIN", salesPermissions: ADMIN }));
    const current = html.match(/<a [^>]*aria-current="page"[^>]*>/g) ?? [];
    expect(current).toHaveLength(2);
    expect(current.every((tag) => tag.includes('href="/sales/invoices"'))).toBe(true);
  });
});
