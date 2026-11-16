import { CrmShell } from "@/components/layout/crm-shell";
import { requireUser } from "@/lib/auth";
import { countPendingForAdmin } from "@/lib/services/hr";
import { getSalesPermissions } from "@/lib/sales/permissions";
import { getWebPermissions } from "@/lib/web/permissions";

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const { user, profile } = await requireUser();
  const userName = [profile.first_name, profile.last_name].filter(Boolean).join(" ") || undefined;

  const pendingCounts = profile.role === "ADMIN" ? await countPendingForAdmin() : undefined;

  return (
    <CrmShell userEmail={user.email} userName={userName} avatarUrl={profile.avatar_url} role={profile.role} salesPermissions={getSalesPermissions(profile)} webPermissions={getWebPermissions(profile)} pendingCounts={pendingCounts}>
      {children}
    </CrmShell>
  );
}
