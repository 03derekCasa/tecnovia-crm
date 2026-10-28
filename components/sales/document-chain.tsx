import { Fragment } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";

export type DocumentChainItem = { label: string; number?: string; href?: string; status?: string; statusLabel?: string };

/** Traceability row Solicitud > Oportunidad > Presupuesto > Pedido > Factura; levels without a document show muted. */
export function DocumentChain({ items }: { items: DocumentChainItem[] }) {
  return (
    <nav aria-label="Cadena de documentos" className="crm-card rounded-2xl p-4">
      <ol className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {items.map((item, index) => {
          const missing = !item.number;
          return (
            <Fragment key={`${item.label}-${index}`}>
              {index > 0 && (
                <li aria-hidden="true" className="flex justify-center text-[#D2D1DD] sm:block">
                  <ChevronDown size={14} className="sm:hidden" />
                  <ChevronRight size={14} className="hidden sm:block" />
                </li>
              )}
              <li className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 sm:justify-start ${missing ? "border-dashed border-[#D2D1DD]" : "border-[#E3E2EC] bg-white"}`}>
                <span className="min-w-0">
                  <span className="crm-kicker block">{item.label}</span>
                  {missing ? (
                    <span className="text-xs text-[#8A8996]">Sin {item.label.toLowerCase()}</span>
                  ) : item.href ? (
                    <Link href={item.href} className="text-xs font-bold text-[#111116] hover:underline">{item.number}</Link>
                  ) : (
                    <span className="text-xs font-bold text-[#111116]">{item.number}</span>
                  )}
                </span>
                {item.status && <StatusBadge status={item.status} label={item.statusLabel} />}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
