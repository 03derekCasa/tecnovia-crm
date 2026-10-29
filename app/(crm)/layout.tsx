import { CrmShell } from "@/components/layout/crm-shell";
import { requireUser } from "@/lib/auth";
import { getSalesPermissions } from "@/lib/sales/permissions";

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const { user, profile } = await requireUser();
  const userName = [profile.first_name, profile.last_name].filter(Boolean).join(" ") || undefined;

  return (
    <CrmShell userEmail={user.email} userName={userName} avatarUrl={profile.avatar_url} role={profile.role} salesPermissions={getSalesPermissions(profile)}>
      {children}
    </CrmShell>
  );
}
