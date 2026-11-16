"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useNavViewer } from "@/components/navigation/nav-context";
import { badgeFor, matchesPath, tabsFor } from "@/lib/navigation/sections";

type TabItem = { label: string; href: string; active?: boolean; count?: number };

/** Route hrefs render as links, active from the current path; `#hash` hrefs stay plain anchors. An explicit `active` always wins. */
export function SectionTabs({ items, ariaLabel = "Secciones" }: { items: TabItem[]; ariaLabel?: string }) {
  const pathname = usePathname();
  return (
    <nav className="crm-tabs" aria-label={ariaLabel}>
      {items.map((item, index) => {
        const content = (
          <>
            {item.label}
            {item.count ? (
              <>
                <span aria-hidden="true" className="ml-1.5 rounded-full bg-attention-50 px-1.5 text-[10px] font-bold leading-4 text-attention-700">{item.count}</span>
                <span className="sr-only"> ({item.count} {item.count === 1 ? "pendiente" : "pendientes"})</span>
              </>
            ) : null}
          </>
        );
        if (item.href.startsWith("#")) {
          return <a key={item.href} href={item.href} className="crm-tab" data-active={item.active ?? index === 0}>{content}</a>;
        }
        const active = item.active ?? matchesPath(pathname, item.href);
        return (
          <Link key={item.href} href={item.href} className="crm-tab" data-active={active} aria-current={active ? "page" : undefined}>{content}</Link>
        );
      })}
    </nav>
  );
}

/** Tabs of a grouped sidebar entry. Renders nothing when the viewer's role has no such group. */
export function EntryTabs({ entry }: { entry: string }) {
  const { role, salesPermissions, webPermissions, pendingCounts } = useNavViewer();
  const tabs = tabsFor(entry, role, salesPermissions, webPermissions);
  if (tabs.length === 0) return null;
  return <SectionTabs items={tabs.map((tab) => ({ label: tab.label, href: tab.href, count: badgeFor(tab, pendingCounts) }))} />;
}
