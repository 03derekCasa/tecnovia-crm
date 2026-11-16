import { describe, expect, it } from "vitest";
import {
  activeEntry,
  badgeFor,
  buildNav,
  defaultOpenGroup,
  matchesPath,
  openGroupsFor,
  parseStoredGroups,
  tabsFor,
} from "@/lib/navigation/sections";
import type { SalesPermissions } from "@/lib/sales/permissions";

const NO_SALES: SalesPermissions = { isAdmin: false, canSell: false, canViewCosts: false, canManageInvoices: false, canManageProducts: false };
const ADMIN: SalesPermissions = { isAdmin: true, canSell: true, canViewCosts: true, canManageInvoices: true, canManageProducts: true };
const SELLER: SalesPermissions = { ...NO_SALES, canSell: true };
const SELLER_INVOICES: SalesPermissions = { ...SELLER, canManageInvoices: true };
const WEB = { canManageWeb: true };
const NO_WEB = { canManageWeb: false };

/** Every route the old flat sidebar linked to, per role. */
const SALES_ROUTES = ["/sales", "/sales/quotes", "/sales/orders", "/sales/products", "/sales/customers", "/sales/pending"];
const INVOICE_ROUTES = ["/sales/invoices", "/sales/payments"];
const WEB_ROUTES = ["/web-pages"];
const ADMIN_ROUTES = [
  "/dashboard", "/contacts", "/companies", "/requests", "/opportunities",
  "/team", "/payroll", "/employee-requests", "/calendar", "/attendance", "/onboarding", "/evaluations", "/admissions",
];
const EMPLOYEE_ROUTES = [
  "/dashboard", "/me", "/documents", "/my-payroll", "/employee-requests", "/calendar", "/attendance", "/onboarding", "/evaluations",
];

function reachable(role: "ADMIN" | "EMPLOYEE", sales: SalesPermissions, web = NO_WEB) {
  return buildNav(role, sales, web)
    .flatMap((group) => group.entries)
    .flatMap((entry) => entry.tabs?.map((tab) => tab.href) ?? [entry.href])
    .sort();
}

describe("buildNav reachability", () => {
  it("keeps every admin route reachable", () => {
    const expected = [...ADMIN_ROUTES, ...SALES_ROUTES, ...INVOICE_ROUTES, ...WEB_ROUTES, "/sales/ai-briefing"].sort();
    expect(reachable("ADMIN", ADMIN, WEB)).toEqual(expected);
  });

  it("keeps every employee route reachable", () => {
    expect(reachable("EMPLOYEE", NO_SALES)).toEqual([...EMPLOYEE_ROUTES].sort());
  });

  it("keeps seller routes, without invoices and briefing unless permitted", () => {
    expect(reachable("EMPLOYEE", SELLER)).toEqual([...EMPLOYEE_ROUTES, ...SALES_ROUTES].sort());
    expect(reachable("EMPLOYEE", SELLER_INVOICES)).toEqual([...EMPLOYEE_ROUTES, ...SALES_ROUTES, ...INVOICE_ROUTES].sort());
  });

  it("only gives Briefing IA to admins", () => {
    expect(reachable("EMPLOYEE", ADMIN, WEB)).not.toContain("/sales/ai-briefing");
  });
});

describe("buildNav structure", () => {
  it("orders admin groups Workspace, CRM, Ventas, Web, Equipo", () => {
    expect(buildNav("ADMIN", ADMIN, WEB).map((g) => g.key)).toEqual(["workspace", "crm", "sales", "web", "team"]);
    expect(buildNav("ADMIN", { ...ADMIN, canSell: false }, WEB).map((g) => g.key)).toEqual(["workspace", "crm", "web", "team"]);
  });

  it("shows Paginas web to an employee only with the flag, after the last group", () => {
    const keys = (sales: SalesPermissions, web: { canManageWeb: boolean }) => buildNav("EMPLOYEE", sales, web).map((g) => g.key);
    expect(keys(NO_SALES, WEB)).toEqual(["my-space", "web"]);
    expect(keys(SELLER, WEB)).toEqual(["my-space", "sales", "web"]);
    expect(keys(SELLER, NO_WEB)).toEqual(["my-space", "sales"]);
    const entry = buildNav("EMPLOYEE", NO_SALES, WEB).flatMap((g) => g.entries).find((e) => e.key === "web-pages");
    expect(entry).toMatchObject({ label: "Páginas web", icon: "web", href: "/web-pages" });
    expect(buildNav("ADMIN", ADMIN, NO_WEB).map((g) => g.key)).toContain("web");
  });

  it("puts Ventas after Mi espacio for sellers and omits it otherwise", () => {
    expect(buildNav("EMPLOYEE", SELLER, NO_WEB).map((g) => g.label)).toEqual(["Mi espacio", "Ventas"]);
    expect(buildNav("EMPLOYEE", NO_SALES, NO_WEB).map((g) => g.label)).toEqual(["Mi espacio"]);
  });

  it("makes only multi-entry groups of a multi-group nav collapsible", () => {
    expect(buildNav("ADMIN", ADMIN, WEB).map((g) => g.collapsible)).toEqual([false, true, true, false, true]);
    expect(buildNav("EMPLOYEE", NO_SALES, NO_WEB)[0]?.collapsible).toBe(false);
    expect(buildNav("EMPLOYEE", SELLER, NO_WEB).map((g) => g.collapsible)).toEqual([true, true]);
  });

  it("hides Facturacion without canManageInvoices and links it to the first permitted tab otherwise", () => {
    const keys = (s: SalesPermissions) => buildNav("EMPLOYEE", s, NO_WEB).flatMap((g) => g.entries).map((e) => e.key);
    expect(keys(SELLER)).not.toContain("invoicing");
    const invoicing = buildNav("EMPLOYEE", SELLER_INVOICES, NO_WEB).flatMap((g) => g.entries).find((e) => e.key === "invoicing");
    expect(invoicing?.href).toBe("/sales/invoices");
  });
});

describe("activeEntry and defaultOpenGroup", () => {
  const nav = buildNav("ADMIN", ADMIN, WEB);

  it("matches an entry through any of its tabs and child routes", () => {
    expect(activeEntry(nav, "/sales/payments")?.key).toBe("invoicing");
    expect(activeEntry(nav, "/employee-requests")?.key).toBe("absences");
    expect(activeEntry(nav, "/contacts/123")?.key).toBe("contacts");
  });

  it("matches the sales overview only on the exact route", () => {
    expect(activeEntry(nav, "/sales")?.key).toBe("sales-overview");
    expect(activeEntry(nav, "/sales/quotes")?.key).toBe("quotes");
    expect(activeEntry(nav, "/sales/unknown")).toBeUndefined();
  });

  it("does not confuse /payroll with /my-payroll", () => {
    expect(activeEntry(nav, "/payroll")?.key).toBe("payroll");
    expect(activeEntry(buildNav("EMPLOYEE", NO_SALES, NO_WEB), "/my-payroll")?.key).toBe("my-profile");
  });

  it("returns the group holding the active route", () => {
    expect(defaultOpenGroup(nav, "/calendar")).toBe("team");
    expect(defaultOpenGroup(nav, "/sales/customers")).toBe("sales");
    expect(defaultOpenGroup(nav, "/settings")).toBeUndefined();
  });
});

describe("tabsFor", () => {
  it("returns the tabs of the admin groups", () => {
    expect(tabsFor("absences", "ADMIN", ADMIN, WEB).map((t) => t.href)).toEqual(["/calendar", "/employee-requests"]);
    expect(tabsFor("talent", "ADMIN", ADMIN, WEB).map((t) => t.label)).toEqual(["Admisiones", "Check de inicio", "Evaluaciones"]);
    expect(tabsFor("catalog", "ADMIN", ADMIN, WEB).map((t) => t.href)).toEqual(["/sales/products", "/sales/customers"]);
  });

  it("filters tabs by permission and returns none for entries a role does not have", () => {
    expect(tabsFor("invoicing", "EMPLOYEE", SELLER, NO_WEB)).toEqual([]);
    expect(tabsFor("invoicing", "EMPLOYEE", SELLER_INVOICES, NO_WEB).map((t) => t.label)).toEqual(["Facturas", "Pagos"]);
    expect(tabsFor("absences", "EMPLOYEE", NO_SALES, NO_WEB)).toEqual([]);
    expect(tabsFor("talent", "EMPLOYEE", NO_SALES, NO_WEB)).toEqual([]);
  });

  it("returns the profile tabs for employees", () => {
    expect(tabsFor("my-profile", "EMPLOYEE", NO_SALES, NO_WEB).map((t) => t.href)).toEqual(["/me", "/documents", "/my-payroll"]);
  });
});

describe("badgeFor", () => {
  const nav = buildNav("ADMIN", ADMIN, WEB);
  const absences = nav.flatMap((g) => g.entries).find((e) => e.key === "absences")!;
  const counts = { absences: 2, requests: 3 };

  it("adds up the tab counts on a grouped entry", () => {
    expect(badgeFor(absences, counts)).toBe(5);
  });

  it("gives each tab its own count", () => {
    expect(absences.tabs!.map((tab) => badgeFor(tab, counts))).toEqual([2, 3]);
  });

  it("is zero without counts or badge keys", () => {
    expect(badgeFor(absences)).toBe(0);
    expect(badgeFor(nav.flatMap((g) => g.entries).find((e) => e.key === "contacts")!, counts)).toBe(0);
  });
});

describe("matchesPath", () => {
  it("ignores query and hash and respects exact", () => {
    expect(matchesPath("/sales/customers", "/sales/customers?tab=a")).toBe(true);
    expect(matchesPath("/sales/customers/company/1", "/sales/customers")).toBe(true);
    expect(matchesPath("/sales/customers/company/1", "/sales/customers", true)).toBe(false);
    expect(matchesPath("/salesx", "/sales")).toBe(false);
  });
});

describe("stored group state", () => {
  it("parses valid state and rejects malformed values", () => {
    expect(parseStoredGroups('{"crm":true,"team":false,"x":1}')).toEqual({ crm: true, team: false });
    expect(parseStoredGroups(null)).toEqual({});
    expect(parseStoredGroups("not json")).toEqual({});
    expect(parseStoredGroups("[true]")).toEqual({});
  });

  it("forces the active group open even when stored closed", () => {
    expect(openGroupsFor({ crm: false, team: true }, "crm")).toEqual({ crm: true, team: true });
    expect(openGroupsFor({ crm: false }, undefined)).toEqual({ crm: false });
  });
});
