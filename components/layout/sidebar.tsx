"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { clsx } from "clsx";
import {
  LayoutDashboard,
  Users,
  Building2,
  Inbox,
  Settings,
  X,
  Sparkles,
  UserCog,
  WalletCards,
  CalendarDays,
  FolderOpen,
  UserRound,
  ClipboardList,
  KanbanSquare,
  ShieldCheck,
  Clock3,
  ListChecks,
  Star,
  UserPlus2,
  BarChart3,
  FileText,
  ShoppingCart,
  Receipt,
  Banknote,
  Package,
  Contact,
  ListTodo,
} from "lucide-react";
import { AiAgentIcon } from "@/components/ai/ai-agent-icon";
import type { AppRole } from "@/lib/auth";
import type { SalesPermissions } from "@/lib/sales/permissions";

type NavItem = { href: string; label: string; icon: any; badge?: string; requires?: keyof SalesPermissions };
export type PendingCounts = { absences: number; requests: number };

// Which pending count feeds which admin nav entry.
const PENDING_BADGE_KEY: Record<string, keyof PendingCounts> = { "/calendar": "absences", "/employee-requests": "requests" };
type NavGroup = { label: string; items: NavItem[] };

const ADMIN_NAV: NavGroup[] = [
  {
    label: "Workspace",
    items: [{ href: "/dashboard", label: "Resumen", icon: LayoutDashboard }],
  },
  {
    label: "CRM",
    items: [
      { href: "/contacts", label: "Contactos", icon: Users },
      { href: "/companies", label: "Empresas", icon: Building2 },
      { href: "/requests", label: "Solicitudes web", icon: Inbox },
      { href: "/opportunities", label: "Oportunidades", icon: KanbanSquare },
    ],
  },
  {
    label: "Equipo",
    items: [
      { href: "/team", label: "Empleados", icon: UserCog },
      { href: "/payroll", label: "Nóminas", icon: WalletCards },
      { href: "/employee-requests", label: "Solicitudes internas", icon: ClipboardList },
      { href: "/calendar", label: "Calendario", icon: CalendarDays },
      { href: "/attendance", label: "Horarios", icon: Clock3 },
      { href: "/onboarding", label: "Check de inicio", icon: ListChecks },
      { href: "/evaluations", label: "Evaluaciones", icon: Star },
      { href: "/admissions", label: "Admisiones", icon: UserPlus2 },
    ],
  },
];

const EMPLOYEE_NAV: NavGroup[] = [
  {
    label: "Mi espacio",
    items: [
      { href: "/dashboard", label: "Resumen", icon: LayoutDashboard },
      { href: "/me", label: "Mis datos", icon: UserRound },
      { href: "/documents", label: "Mis documentos", icon: FolderOpen },
      { href: "/my-payroll", label: "Mis nóminas", icon: WalletCards },
      { href: "/employee-requests", label: "Mis solicitudes", icon: ClipboardList },
      { href: "/calendar", label: "Ausencias y cobertura", icon: CalendarDays },
      { href: "/attendance", label: "Mi horario", icon: Clock3 },
      { href: "/onboarding", label: "Check de inicio", icon: ListChecks },
      { href: "/evaluations", label: "Mis evaluaciones", icon: Star },
    ],
  },
];

const SALES_ITEMS: NavItem[] = [
  { href: "/sales", label: "Resumen", icon: BarChart3 },
  { href: "/sales/quotes", label: "Presupuestos", icon: FileText },
  { href: "/sales/orders", label: "Pedidos", icon: ShoppingCart },
  { href: "/sales/invoices", label: "Facturas", icon: Receipt, requires: "canManageInvoices" },
  { href: "/sales/payments", label: "Pagos", icon: Banknote, requires: "canManageInvoices" },
  { href: "/sales/products", label: "Productos", icon: Package },
  { href: "/sales/customers", label: "Clientes", icon: Contact },
  { href: "/sales/pending", label: "Pendientes", icon: ListTodo },
];

const AI_BRIEFING_ITEM: NavItem = { href: "/sales/ai-briefing", label: "Briefing IA", icon: AiAgentIcon };

function buildGroups(role: AppRole, sales: SalesPermissions): NavGroup[] {
  const groups = role === "ADMIN" ? [...ADMIN_NAV] : [...EMPLOYEE_NAV];
  if (!sales.canSell) return groups;
  const items = SALES_ITEMS.filter((item) => !item.requires || sales[item.requires]);
  if (role === "ADMIN") items.push(AI_BRIEFING_ITEM);
  const salesGroup: NavGroup = { label: "Ventas", items };
  // Admins see Ventas right after "CRM"; sellers right after "Mi espacio".
  groups.splice(role === "ADMIN" ? 2 : groups.length, 0, salesGroup);
  return groups;
}

function Brand({ expanded = true }: { expanded?: boolean }) {
  return (
    <Link href="/dashboard" className="flex h-12 items-center gap-3 px-3">
      <Image src="/brand/tecnovia-mark.png" alt="Tecnovia" width={36} height={36} className="h-9 w-9 shrink-0 rounded-[12px] shadow-sm" />
      <span className={clsx("sidebar-copy min-w-0", expanded && "sidebar-copy-force")}> 
        <span className="block truncate text-sm font-bold tracking-[-0.02em] text-[#111116]">Tecnovia</span>
        <span className="block truncate text-[9px] font-bold uppercase tracking-[.18em] text-[#8A8996]">Workspace</span>
      </span>
    </Link>
  );
}

function NavContent({ role, salesPermissions, pendingCounts, onClose, mobile = false }: { role: AppRole; salesPermissions: SalesPermissions; pendingCounts?: PendingCounts; onClose?: () => void; mobile?: boolean }) {
  const pathname = usePathname();
  const groups = buildGroups(role, salesPermissions);

  return (
    <>
      <nav className="sidebar-nav mt-4 flex-1 overflow-y-auto px-2" aria-label="Navegación del CRM">
        {groups.map((group) => (
          <div key={group.label} className="mb-5">
            <p className={clsx("sidebar-section-label px-3 pb-2 text-[9px] font-bold uppercase tracking-[.17em] text-[#8A8996]", mobile && "sidebar-copy-force")}>{group.label}</p>
            <div className="space-y-1">
              {group.items.map(({ href, label, icon: Icon }) => {
                const pending = pendingCounts && PENDING_BADGE_KEY[href] ? pendingCounts[PENDING_BADGE_KEY[href]] : 0;
                const active = pathname === href || (href !== "/sales" && pathname.startsWith(`${href}/`));
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={onClose}
                    title={mobile ? undefined : label}
                    className={clsx(
                      "sidebar-link group flex h-10 items-center gap-3 rounded-xl px-3 text-[12px] font-semibold transition-all",
                      active
                        ? "bg-[#111116] text-white shadow-sm"
                        : "text-[#55545F] hover:bg-[#F4F4F8] hover:text-[#111116]"
                    )}
                  >
                    <span className="relative shrink-0">
                      <Icon
                        size={17}
                        strokeWidth={1.9}
                        className={clsx(active ? "text-brand-300" : "text-[#8A8996] group-hover:text-[#55545F]")}
                      />
                      {pending > 0 && <span aria-hidden="true" className={clsx("absolute -right-1 -top-1 h-2 w-2 rounded-full bg-attention-500 ring-2", active ? "ring-ink" : "ring-white", mobile ? "hidden" : "sidebar-dot")} />}
                    </span>
                    <span className={clsx("sidebar-copy whitespace-nowrap", mobile && "sidebar-copy-force")}>{label}</span>
                    {pending > 0 && (
                      <span aria-hidden="true" className={clsx("sidebar-copy ml-auto rounded-full bg-attention-50 px-1.5 text-[10px] font-bold leading-4 text-attention-700", mobile && "sidebar-copy-force")}>{pending}</span>
                    )}
                    {pending > 0 && <span className="sr-only"> ({pending} {pending === 1 ? "pendiente" : "pendientes"})</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-[#E3E2EC] p-2">
        <Link
          href="/settings"
          onClick={onClose}
          title={mobile ? undefined : "Configuración"}
          className={clsx(
            "sidebar-link flex h-10 items-center gap-3 rounded-xl px-3 text-[12px] font-semibold transition-colors",
            pathname.startsWith("/settings") ? "bg-[#F4F4F8] text-[#111116]" : "text-[#55545F] hover:bg-[#F4F4F8] hover:text-[#111116]"
          )}
        >
          <Settings size={17} strokeWidth={1.9} className="shrink-0" />
          <span className={clsx("sidebar-copy", mobile && "sidebar-copy-force")}>Configuración</span>
        </Link>

        <div className="sidebar-workspace mt-2 flex h-10 items-center gap-3 rounded-xl bg-brand-50 px-3 text-brand-700">
          {role === "ADMIN" ? <ShieldCheck size={16} className="shrink-0" /> : <Sparkles size={16} className="shrink-0" />}
          <span className={clsx("sidebar-copy min-w-0", mobile && "sidebar-copy-force")}> 
            <span className="block truncate text-[10px] font-bold">{role === "ADMIN" ? "Administrador" : "Empleado"}</span>
            <span className="block truncate text-[9px] text-brand-600/70">Tecnovia</span>
          </span>
        </div>
      </div>
    </>
  );
}

export function Sidebar({ role, salesPermissions, pendingCounts, open = false, onClose }: { role: AppRole; salesPermissions: SalesPermissions; pendingCounts?: PendingCounts; open?: boolean; onClose?: () => void }) {
  return (
    <>
      {/* Desktop: reserva solo 72px. El panel se expande por encima del contenido al acercar el ratón. */}
      <aside className="sidebar-desktop relative hidden w-[72px] shrink-0 md:block">
        <div className="sidebar-panel absolute inset-y-0 left-0 z-40 flex w-[72px] flex-col overflow-hidden border-r border-[#E3E2EC] bg-white shadow-[8px_0_24px_rgba(17,17,22,0)] transition-[width,box-shadow] duration-200 ease-out hover:w-[244px] hover:shadow-[10px_0_34px_rgba(17,17,22,.08)]">
          <div className="px-1.5 pt-3"><Brand expanded={false} /></div>
          <NavContent role={role} salesPermissions={salesPermissions} pendingCounts={pendingCounts} />
        </div>
      </aside>

      {/* Mobile */}
      <div className={clsx("fixed inset-0 z-50 md:hidden", open ? "" : "pointer-events-none")}>
        <button
          className={clsx("absolute inset-0 bg-[#111116]/25 backdrop-blur-[2px] transition-opacity", open ? "opacity-100" : "opacity-0")}
          onClick={onClose}
          aria-label="Cerrar menú"
        />
        <aside
          className={clsx(
            "absolute inset-y-0 left-0 flex w-[285px] max-w-[88vw] flex-col bg-white shadow-2xl transition-transform duration-200",
            open ? "translate-x-0" : "-translate-x-full"
          )}
        >
          <div className="flex items-center justify-between px-1.5 pt-3">
            <Brand />
            <button onClick={onClose} aria-label="Cerrar menú" className="mr-2 rounded-lg p-2 text-[#8A8996] hover:bg-[#F4F4F8] hover:text-[#111116]">
              <X size={18} />
            </button>
          </div>
          <NavContent role={role} salesPermissions={salesPermissions} pendingCounts={pendingCounts} onClose={onClose} mobile />
        </aside>
      </div>
    </>
  );
}
