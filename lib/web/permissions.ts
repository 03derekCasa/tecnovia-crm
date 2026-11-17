import "server-only";
import { redirect } from "next/navigation";
import { requireUser, type CurrentProfile } from "@/lib/auth";

export type WebPermissions = {
  isAdmin: boolean;
  canManageWeb: boolean;
  canPublish: boolean;
};

/** Mirrors the SQL helper can_manage_web(): ADMIN or the profile flag. Only admins publish. */
export function getWebPermissions(profile: CurrentProfile): WebPermissions {
  const isAdmin = profile.role === "ADMIN";
  return {
    isAdmin,
    canManageWeb: isAdmin || profile.can_manage_web === true,
    canPublish: isAdmin,
  };
}

export async function requireWebPermission(flag: "canManageWeb" | "canPublish" = "canManageWeb") {
  const { user, profile } = await requireUser();
  const permissions = getWebPermissions(profile);
  if (!permissions[flag]) redirect("/dashboard");
  return { user, profile, permissions };
}
