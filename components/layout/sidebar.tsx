"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ComponentType } from "react";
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
  Package,
  ListTodo,
  ChevronDown,
  Globe,
} from "lucide-react";
import { AiAgentIcon } from "@/components/ai/ai-agent-icon";
import type { AppRole } from "@/lib/auth";
import {
  activeEntry,
  badgeFor,
  buildNav,
  defaultOpenGroup,
  openGroupsFor,
  parseStoredGroups,
  type IconKey,
  type NavGroup,
  type PendingCounts,
} from "@/lib/navigation/sections";
import type { SalesPermissions } from "@/lib/sales/permissions";
import type { WebPermissions } from "@/lib/web/permissions";

type NavIcon = ComponentType<{ size: number; strokeWidth?: number; className?: string }>;

const ICONS: Record<IconKey, NavIcon> = {
  dashboard: LayoutDashboard,
  contacts: Users,
  companies: Building2,
  requests: Inbox,
  opportunities: KanbanSquare,
  sales: BarChart3,
  quotes: FileText,
  orders: ShoppingCart,
  invoicing: Receipt,
  catalog: Package,
  pending: ListTodo,
  "ai-briefing": AiAgentIcon,
  web: Globe,
  team: UserCog,
  payroll: WalletCards,
  absences: CalendarDays,
  attendance: Clock3,
  talent: UserPlus2,
  profile: UserRound,
  "my-requests": ClipboardList,
  onboarding: ListChecks,
  evaluations: Star,
};

const STORAGE_KEY = "crm.sidebar.groups";

/**
 * Open/closed state of the collapsible groups. The server render and first client render only open the active
 * group; the persisted state is read in an effect so hydration matches. The active group always opens on load
 * and on navigation, even if it was stored closed.
 */
function useOpenGroups(activeGroup: string | undefined) {
  const [open, setOpen] = useState<Record<string, boolean>>(() => openGroupsFor({}, activeGroup));

  useEffect(() => {
    try {
      setOpen(openGroupsFor(parseStoredGroups(localStorage.getItem(STORAGE_KEY)), activeGroup));
    } catch {
      // Storage unavailable (private mode, blocked): keep the default state.
    }
    // Only on mount: later navigation is handled by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeGroup) setOpen((current) => (current[activeGroup] ? current : { ...current, [activeGroup]: true }));
  }, [activeGroup]);

  const toggle = (key: string) => {
    const next = { ...open, [key]: !open[key] };
    setOpen(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Not persisting is harmless.
    }
  };

  return { open, toggle };
}

function Brand({ expanded = true }: { expanded?: boolean }) {
  return (
    <Link href="/dashboard" className="flex h-12 items-center gap-3 px-3">
      <Image src="/brand/tecnovia-mark.png" alt="Tecnovia" width={36} height={36} className="h-9 w-9 shrink-0 rounded-[12px] shadow-sm" />
      <span className={clsx("sidebar-copy min-w-0", expanded && "sidebar-copy-force")}> 
        <span className="block truncate text-sm font-bold tracking-[-0.02em] text-ink">Tecnovia</span>
        <span className="block truncate text-[9px] font-bold uppercase tracking-[.18em] text-muted">Workspace</span>
      </span>
    </Link>
  );
}

function NavContent({ nav, pathname, open, onToggle, role, pendingCounts, onClose, mobile = false }: { nav: NavGroup[]; pathname: string; open: Record<string, boolean>; onToggle: (key: string) => void; role: AppRole; pendingCounts?: PendingCounts; onClose?: () => void; mobile?: boolean }) {
  const active = activeEntry(nav, pathname);
  const prefix = mobile ? "m" : "d";

  return (
    <>
      <nav className="sidebar-nav mt-4 flex-1 overflow-y-auto px-2" aria-label="Navegación del CRM">
        {nav.map((group) => {
          const expanded = !group.collapsible || Boolean(open[group.key]);
          const listId = `sidebar-group-${prefix}-${group.key}`;
          return (
            <div key={group.key} className={clsx(!group.collapsible && "mb-5")}>
              {group.collapsible ? (
                <button
                  type="button"
                  onClick={() => onToggle(group.key)}
                  aria-expanded={expanded}
                  aria-controls={listId}
                  className={clsx("sidebar-group-header group text-[9px] font-bold uppercase tracking-[.17em] text-muted hover:text-ink", mobile && "sidebar-group-header-force")}
                >
                  <span className={clsx("sidebar-section-label", mobile && "sidebar-copy-force")}>{group.label}</span>
                  <ChevronDown size={13} strokeWidth={2} className={clsx("sidebar-section-label shrink-0 transition-transform", mobile && "sidebar-copy-force", !expanded && "-rotate-90")} aria-hidden="true" />
                </button>
              ) : (
                <p className={clsx("sidebar-section-label px-3 pb-2 text-[9px] font-bold uppercase tracking-[.17em] text-muted", mobile && "sidebar-copy-force")}>{group.label}</p>
              )}
              <div id={listId} hidden={!expanded} className="mb-2 space-y-1">
                {group.entries.map((entry) => {
                  const Icon = ICONS[entry.icon];
                  const pending = badgeFor(entry, pendingCounts);
                  const isActive = entry === active;
                  return (
                    <Link
                      key={entry.key}
                      href={entry.href}
                      onClick={onClose}
                      aria-current={isActive ? "page" : undefined}
                      title={mobile ? undefined : entry.label}
                      className={clsx(
                        "sidebar-link group flex h-10 items-center gap-3 rounded-xl px-3 text-[12px] font-semibold transition-all",
                        isActive
                          ? "bg-ink text-white shadow-sm"
                          : "text-secondary hover:bg-card hover:text-ink"
                      )}
                    >
                      <span className="relative shrink-0">
                        <Icon
                          size={17}
                          strokeWidth={1.9}
                          className={clsx(isActive ? "text-brand-300" : "text-muted group-hover:text-secondary")}
                        />
                        {pending > 0 && <span aria-hidden="true" className={clsx("absolute -right-1 -top-1 h-2 w-2 rounded-full bg-attention-500 ring-2", isActive ? "ring-ink" : "ring-white", mobile ? "hidden" : "sidebar-dot")} />}
                      </span>
                      <span className={clsx("sidebar-copy whitespace-nowrap", mobile && "sidebar-copy-force")}>{entry.label}</span>
                      {pending > 0 && (
                        <span aria-hidden="true" className={clsx("sidebar-copy ml-auto rounded-full bg-attention-50 px-1.5 text-[10px] font-bold leading-4 text-attention-700", mobile && "sidebar-copy-force")}>{pending}</span>
                      )}
                      {pending > 0 && <span className="sr-only"> ({pending} {pending === 1 ? "pendiente" : "pendientes"})</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-line-soft p-2">
        <Link
          href="/settings"
          onClick={onClose}
          title={mobile ? undefined : "Configuración"}
          className={clsx(
            "sidebar-link flex h-10 items-center gap-3 rounded-xl px-3 text-[12px] font-semibold transition-colors",
            pathname.startsWith("/settings") ? "bg-card text-ink" : "text-secondary hover:bg-card hover:text-ink"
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

export function Sidebar({ role, salesPermissions, webPermissions, pendingCounts, open = false, onClose }: { role: AppRole; salesPermissions: SalesPermissions; webPermissions: Pick<WebPermissions, "canManageWeb">; pendingCounts?: PendingCounts; open?: boolean; onClose?: () => void }) {
  const pathname = usePathname();
  const nav = buildNav(role, salesPermissions, webPermissions);
  const { open: openGroups, toggle } = useOpenGroups(defaultOpenGroup(nav, pathname));
  const navProps = { nav, pathname, open: openGroups, onToggle: toggle, role, pendingCounts };

  return (
    <>
      {/* Desktop: reserva solo 72px. El panel se expande por encima del contenido al acercar el ratón. */}
      <aside className="sidebar-desktop relative hidden w-[72px] shrink-0 md:block">
        <div className="sidebar-panel absolute inset-y-0 left-0 z-40 flex w-[72px] flex-col overflow-hidden border-r border-line-soft bg-white shadow-[8px_0_24px_rgba(17,17,22,0)] transition-[width,box-shadow] duration-200 ease-out hover:w-[244px] hover:shadow-[10px_0_34px_rgba(17,17,22,.08)] has-[:focus-visible]:w-[244px] has-[:focus-visible]:shadow-[10px_0_34px_rgba(17,17,22,.08)]">
          <div className="px-1.5 pt-3"><Brand expanded={false} /></div>
          <NavContent {...navProps} />
        </div>
      </aside>

      {/* Mobile */}
      <div className={clsx("fixed inset-0 z-50 md:hidden", open ? "" : "pointer-events-none")}>
        <button
          className={clsx("absolute inset-0 bg-ink/25 backdrop-blur-[2px] transition-opacity", open ? "opacity-100" : "opacity-0")}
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
            <button onClick={onClose} aria-label="Cerrar menú" className="mr-2 rounded-lg p-2 text-muted hover:bg-card hover:text-ink">
              <X size={18} />
            </button>
          </div>
          <NavContent {...navProps} onClose={onClose} mobile />
        </aside>
      </div>
    </>
  );
}
