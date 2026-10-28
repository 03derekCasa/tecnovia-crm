import { requireSalesPermission } from "@/lib/sales/permissions";

export default async function SalesLayout({ children }: { children: React.ReactNode }) {
  await requireSalesPermission();
  return <>{children}</>;
}
