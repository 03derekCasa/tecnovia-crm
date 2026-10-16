import Link from "next/link";
import { ChevronRight } from "lucide-react";

export type BreadcrumbItem = { label: string; href?: string };

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav aria-label="Migas de pan" className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-[#8A8996]">
      {items.map((item, index) => (
        <span key={`${item.label}-${index}`} className="inline-flex items-center gap-1.5">
          {index > 0 && <ChevronRight size={11} className="text-[#CFCEDB]" aria-hidden="true" />}
          {item.href ? <Link href={item.href} className="hover:text-[#111116]">{item.label}</Link> : <span className="text-[#55545F]">{item.label}</span>}
        </span>
      ))}
    </nav>
  );
}
