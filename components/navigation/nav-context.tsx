"use client";
import { createContext, useContext } from "react";
import type { AppRole } from "@/lib/auth";
import type { PendingCounts } from "@/lib/navigation/sections";
import type { SalesPermissions } from "@/lib/sales/permissions";
import type { WebPermissions } from "@/lib/web/permissions";

export type NavViewer = { role: AppRole; salesPermissions: SalesPermissions; webPermissions: Pick<WebPermissions, "canManageWeb">; pendingCounts?: PendingCounts };

const NavContext = createContext<NavViewer | null>(null);

/** Gives pages the role, sales and web permissions and pending counts the layout already loaded, so they need no extra query. */
export const NavProvider = NavContext.Provider;

export function useNavViewer(): NavViewer {
  const viewer = useContext(NavContext);
  if (!viewer) throw new Error("useNavViewer must be used inside the CRM shell");
  return viewer;
}
