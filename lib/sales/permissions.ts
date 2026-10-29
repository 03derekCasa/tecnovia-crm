import "server-only";
import { redirect } from "next/navigation";
import { requireUser, type CurrentProfile } from "@/lib/auth";

export type SalesPermissions = {
  isAdmin: boolean;
  canSell: boolean;
  canViewCosts: boolean;
  canManageInvoices: boolean;
  canManageProducts: boolean;
};

/** Mirrors the SQL helpers can_sell(), can_view_costs(), ...: ADMIN has every flag implicitly. */
export function getSalesPermissions(profile: CurrentProfile): SalesPermissions {
  const isAdmin = profile.role === "ADMIN";
  const sells = profile.sales_enabled === true;
  return {
    isAdmin,
    canSell: isAdmin || sells,
    canViewCosts: isAdmin || (sells && profile.can_view_costs === true),
    canManageInvoices: isAdmin || (sells && profile.can_manage_invoices === true),
    canManageProducts: isAdmin || (sells && profile.can_manage_products === true),
  };
}

export async function requireSalesPermission(flag: keyof SalesPermissions = "canSell") {
  const { user, profile } = await requireUser();
  const permissions = getSalesPermissions(profile);
  if (!permissions[flag]) redirect("/dashboard");
  return { user, profile, permissions };
}

/** Permissions of a trusted system job (cron) that reads the CRM without a signed-in user. */
export const SYSTEM_PERMISSIONS: SalesPermissions = {
  isAdmin: true,
  canSell: true,
  canViewCosts: true,
  canManageInvoices: true,
  canManageProducts: true,
};
