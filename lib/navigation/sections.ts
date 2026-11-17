import type { AppRole } from "@/lib/auth";
import type { SalesPermissions } from "@/lib/sales/permissions";
import type { WebPermissions } from "@/lib/web/permissions";

/** Single source of truth for the sidebar and the in-page section tabs. Pure: no React, no icons. */

export type PendingCounts = { absences: number; requests: number };
export type BadgeKey = keyof PendingCounts;

export type IconKey =
  | "dashboard" | "contacts" | "companies" | "requests" | "opportunities"
  | "sales" | "quotes" | "orders" | "invoicing" | "catalog" | "pending" | "ai-briefing"
  | "team" | "payroll" | "absences" | "attendance" | "talent"
  | "web" | "profile" | "my-requests" | "onboarding" | "evaluations";

export type NavTab = { label: string; href: string; requires?: keyof SalesPermissions; badges?: BadgeKey[] };
export type NavEntry = {
  key: string;
  label: string;
  icon: IconKey;
  href: string;
  /** Route prefixes that make the entry active (the href, or the href of each tab). */
  paths: string[];
  /** Active only on the exact route (the sales overview would otherwise match every /sales/* page). */
  exact?: boolean;
  badges?: BadgeKey[];
  tabs?: NavTab[];
};
export type NavGroup = { key: string; label: string; collapsible: boolean; entries: NavEntry[] };

type EntryDef = {
  key: string;
  label: string;
  icon: IconKey;
  href?: string;
  exact?: boolean;
  adminOnly?: boolean;
  badges?: BadgeKey[];
  tabs?: NavTab[];
};
type GroupDef = { key: string; label: string; entries: EntryDef[] };

const single = (key: string, label: string, icon: IconKey, href: string, extra: Partial<EntryDef> = {}): EntryDef => ({ key, label, icon, href, ...extra });

const WORKSPACE: GroupDef = { key: "workspace", label: "Workspace", entries: [single("dashboard", "Resumen", "dashboard", "/dashboard")] };

const CRM: GroupDef = {
  key: "crm",
  label: "CRM",
  entries: [
    single("contacts", "Contactos", "contacts", "/contacts"),
    single("companies", "Empresas", "companies", "/companies"),
    single("requests", "Solicitudes web", "requests", "/requests"),
    single("opportunities", "Oportunidades", "opportunities", "/opportunities"),
  ],
};

const SALES: GroupDef = {
  key: "sales",
  label: "Ventas",
  entries: [
    single("sales-overview", "Resumen de ventas", "sales", "/sales", { exact: true }),
    single("quotes", "Presupuestos", "quotes", "/sales/quotes"),
    single("orders", "Pedidos", "orders", "/sales/orders"),
    {
      key: "invoicing", label: "Facturación", icon: "invoicing",
      tabs: [
        { label: "Facturas", href: "/sales/invoices", requires: "canManageInvoices" },
        { label: "Pagos", href: "/sales/payments", requires: "canManageInvoices" },
      ],
    },
    {
      key: "catalog", label: "Catálogo", icon: "catalog",
      tabs: [{ label: "Productos", href: "/sales/products" }, { label: "Clientes", href: "/sales/customers" }],
    },
    single("pending", "Pendientes", "pending", "/sales/pending"),
    single("ai-briefing", "Briefing IA", "ai-briefing", "/sales/ai-briefing", { adminOnly: true }),
  ],
};

const WEB: GroupDef = { key: "web", label: "Web", entries: [single("web-pages", "Páginas web", "web", "/web-pages")] };

const TEAM: GroupDef = {
  key: "team",
  label: "Equipo",
  entries: [
    single("team", "Empleados", "team", "/team"),
    single("payroll", "Nóminas", "payroll", "/payroll"),
    {
      key: "absences", label: "Ausencias", icon: "absences",
      tabs: [
        { label: "Calendario", href: "/calendar", badges: ["absences"] },
        { label: "Solicitudes internas", href: "/employee-requests", badges: ["requests"] },
      ],
    },
    single("attendance", "Horarios", "attendance", "/attendance"),
    {
      key: "talent", label: "Talento", icon: "talent",
      tabs: [
        { label: "Admisiones", href: "/admissions" },
        { label: "Check de inicio", href: "/onboarding" },
        { label: "Evaluaciones", href: "/evaluations" },
      ],
    },
  ],
};

const MY_SPACE: GroupDef = {
  key: "my-space",
  label: "Mi espacio",
  entries: [
    single("dashboard", "Resumen", "dashboard", "/dashboard"),
    {
      key: "my-profile", label: "Mi ficha", icon: "profile",
      tabs: [{ label: "Ficha", href: "/me" }, { label: "Documentos", href: "/documents" }, { label: "Nóminas", href: "/my-payroll" }],
    },
    single("my-requests", "Mis solicitudes", "my-requests", "/employee-requests"),
    single("my-absences", "Ausencias y cobertura", "absences", "/calendar"),
    single("my-attendance", "Mi horario", "attendance", "/attendance"),
    single("my-onboarding", "Check de inicio", "onboarding", "/onboarding"),
    single("my-evaluations", "Mis evaluaciones", "evaluations", "/evaluations"),
  ],
};

function buildEntry(def: EntryDef, role: AppRole, sales: SalesPermissions): NavEntry | null {
  const { tabs: allTabs, href, adminOnly, ...rest } = def;
  if (adminOnly && role !== "ADMIN") return null;
  if (!allTabs) return { ...rest, href: href!, paths: [href!] };
  const tabs = allTabs.filter((tab) => !tab.requires || sales[tab.requires]);
  const [first] = tabs;
  if (!first) return null;
  return { ...rest, href: first.href, paths: tabs.map((tab) => tab.href), tabs };
}

function buildGroup(def: GroupDef, role: AppRole, sales: SalesPermissions, multiGroup: boolean): NavGroup {
  const entries = def.entries.flatMap((entry) => buildEntry(entry, role, sales) ?? []);
  return { key: def.key, label: def.label, entries, collapsible: multiGroup && entries.length > 1 };
}

/** Groups to render. Admins see Ventas and Web right after CRM; employees get them after "Mi espacio", Web last. */
export function buildNav(role: AppRole, sales: SalesPermissions, web: Pick<WebPermissions, "canManageWeb">): NavGroup[] {
  const isAdmin = role === "ADMIN";
  const defs = isAdmin ? [WORKSPACE, CRM, TEAM] : [MY_SPACE];
  if (sales.canSell) defs.splice(isAdmin ? 2 : defs.length, 0, SALES);
  if (isAdmin || web.canManageWeb) defs.splice(isAdmin ? defs.length - 1 : defs.length, 0, WEB);
  return defs.map((def) => buildGroup(def, role, sales, defs.length > 1));
}

/** True when `pathname` is `href` (ignoring query and hash) or a child route of it. */
export function matchesPath(pathname: string, href: string, exact = false): boolean {
  const path = href.split(/[?#]/)[0];
  return pathname === path || (!exact && pathname.startsWith(`${path}/`));
}

export function activeEntry(nav: NavGroup[], pathname: string): NavEntry | undefined {
  return nav.flatMap((group) => group.entries).find((entry) => entry.paths.some((path) => matchesPath(pathname, path, entry.exact)));
}

/** Key of the group that contains the active route, if any. */
export function defaultOpenGroup(nav: NavGroup[], pathname: string): string | undefined {
  const entry = activeEntry(nav, pathname);
  return nav.find((group) => entry && group.entries.includes(entry))?.key;
}

/** Tabs of a grouped entry for this role and permissions; empty when the entry does not exist for them. */
export function tabsFor(entryKey: string, role: AppRole, sales: SalesPermissions, web: Pick<WebPermissions, "canManageWeb">): NavTab[] {
  return buildNav(role, sales, web).flatMap((group) => group.entries).find((entry) => entry.key === entryKey)?.tabs ?? [];
}

/** Pending count shown next to an entry or tab. A grouped entry adds up the counts of its tabs. */
export function badgeFor(item: { badges?: BadgeKey[]; tabs?: NavTab[] }, counts?: PendingCounts): number {
  if (!counts) return 0;
  const keys = item.tabs ? item.tabs.flatMap((tab) => tab.badges ?? []) : item.badges ?? [];
  return keys.reduce((total, key) => total + counts[key], 0);
}

/** Parses the persisted open/closed state of the groups; anything malformed yields an empty state. */
export function parseStoredGroups(raw: string | null): Record<string, boolean> {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((pair): pair is [string, boolean] => typeof pair[1] === "boolean"));
  } catch {
    return {};
  }
}

/** Stored state with the group of the active route forced open. */
export function openGroupsFor(stored: Record<string, boolean>, activeGroup?: string): Record<string, boolean> {
  return activeGroup ? { ...stored, [activeGroup]: true } : stored;
}
