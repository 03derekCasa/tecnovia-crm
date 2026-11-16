import type { Metadata } from "next";
import { requireWebPermission } from "@/lib/web/permissions";

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Landing renders for staff with the web permission, without the CRM shell.
export default async function WebRenderLayout({ children }: { children: React.ReactNode }) {
  await requireWebPermission();
  return children;
}
