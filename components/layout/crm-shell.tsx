"use client";
import { useState } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { HeaderWrapper } from "@/components/layout/header-wrapper";
import { NavProvider } from "@/components/navigation/nav-context";
import type { AppRole } from "@/lib/auth";
import type { PendingCounts } from "@/lib/navigation/sections";
import type { SalesPermissions } from "@/lib/sales/permissions";
import type { WebPermissions } from "@/lib/web/permissions";

export function CrmShell({
  userEmail,
  userName,
  avatarUrl,
  role,
  salesPermissions,
  webPermissions,
  pendingCounts,
  children,
}: {
  userEmail?: string;
  userName?: string;
  avatarUrl?: string | null;
  role: AppRole;
  salesPermissions: SalesPermissions;
  webPermissions: Pick<WebPermissions, "canManageWeb">;
  pendingCounts?: PendingCounts;
  children: React.ReactNode;
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <NavProvider value={{ role, salesPermissions, webPermissions, pendingCounts }}>
      <div className="flex h-screen overflow-hidden bg-canvas">
        <Sidebar role={role} salesPermissions={salesPermissions} webPermissions={webPermissions} pendingCounts={pendingCounts} open={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <HeaderWrapper
            role={role}
            userEmail={userEmail}
            userName={userName}
            avatarUrl={avatarUrl}
            onMenuClick={() => setMobileNavOpen(true)}
          />
          <main className="scrollbar-thin crm-grid-bg flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1560px] p-4 sm:p-5 lg:p-7 xl:p-8">{children}</div>
          </main>
        </div>
      </div>
    </NavProvider>
  );
}
