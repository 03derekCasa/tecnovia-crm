import { Fragment } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import type { ChainLevel } from "@/lib/sales/chain";

const MUTED_TEXT: Record<"present" | "unavailable", string> = { present: "Vinculada", unavailable: "No disponible" };

/** Traceability row Solicitud > Oportunidad > Presupuesto > Pedido > Facturas (levels built with lib/sales/chain). */
export function DocumentChain({ items }: { items: ChainLevel[] }) {
  return (
    <nav aria-label="Cadena de documentos" className="crm-card rounded-2xl p-4">
      <ol className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {items.map((item, index) => (
          <Fragment key={`${item.label}-${index}`}>
            {index > 0 && (
              <li aria-hidden="true" className="flex justify-center text-[#D2D1DD] sm:block">
                <ChevronDown size={14} className="sm:hidden" />
                <ChevronRight size={14} className="hidden sm:block" />
              </li>
            )}
            <li className={`rounded-xl border px-3 py-2 ${item.state === "linked" || item.state === "present" ? "border-[#E3E2EC] bg-white" : "border-dashed border-[#D2D1DD]"}`}>
              <span className="crm-kicker block">{item.label}</span>
              {item.state === "linked" ? (
                <ul className="space-y-1">
                  {item.documents.map((doc) => (
                    <li key={doc.number} className="flex flex-wrap items-center justify-between gap-2 sm:justify-start">
                      {doc.href ? (
                        <Link href={doc.href} className="text-xs font-bold text-[#111116] hover:underline">{doc.number}</Link>
                      ) : (
                        <span className="text-xs font-bold text-[#111116]">{doc.number}</span>
                      )}
                      {doc.status && <StatusBadge status={doc.status} label={doc.statusLabel} />}
                    </li>
                  ))}
                </ul>
              ) : item.state === "missing" ? (
                <span className="text-xs text-[#8A8996]">{item.missingText}</span>
              ) : (
                <span className={`text-xs ${item.state === "present" ? "font-semibold text-[#55545F]" : "text-[#8A8996]"}`}>{MUTED_TEXT[item.state]}</span>
              )}
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  );
}
