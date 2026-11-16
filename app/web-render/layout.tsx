import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { robots: { index: false, follow: false } };

// Landing renders for signed-in staff, without the CRM shell.
export default async function WebRenderLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return children;
}
