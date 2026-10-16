import Link from "next/link";
import { KanbanSquare, Sparkles, TrendingUp, Inbox, ArrowUpRight } from "lucide-react";
import { listOpportunities } from "@/lib/services/opportunities";
import { KanbanBoard } from "@/components/opportunities/kanban-board";

export default async function OpportunitiesPage() {
  const items = await listOpportunities();
  const openValue = items
    .filter((x: any) => !["WON", "LOST"].includes(x.stage))
    .reduce((sum: number, x: any) => sum + Number(x.value || 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="crm-kicker">Pipeline comercial</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Oportunidades</h2>
          <p className="mt-1 max-w-2xl text-xs text-[#55545F]">
            Cada solicitud web genera automáticamente una oportunidad con un valor base de 500 €. Abre una tarjeta para editar el importe, consultar toda la solicitud y añadir apuntes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/requests"
            className="inline-flex items-center gap-2 rounded-xl border border-[#D2D1DD] bg-white px-3 py-2 text-[10px] font-semibold text-[#55545F] shadow-sm transition hover:bg-[#F4F4F8]"
          >
            <Inbox size={13} className="text-brand-600" /> Solicitudes web <ArrowUpRight size={11} />
          </Link>
          <div className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-[10px] text-[#55545F] shadow-sm ring-1 ring-[#E3E2EC]">
            <KanbanSquare size={13} className="text-brand-600" />
            <span>Pipeline abierto</span>
            <strong className="text-[#111116]">
              {new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(openValue)}
            </strong>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="crm-card flex gap-3 rounded-2xl p-4">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Sparkles size={16}/></span>
          <div>
            <h3 className="text-xs font-bold text-[#111116]">Organización por etapas</h3>
            <p className="mt-1 text-[11px] leading-5 text-[#55545F]">
              Arrastra las tarjetas para cambiar de etapa. También puedes hacer clic sobre una oportunidad para abrir la información completa de la solicitud que la originó.
            </p>
          </div>
        </div>

        <div className="crm-card flex gap-3 rounded-2xl p-4">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><TrendingUp size={16}/></span>
          <div>
            <h3 className="text-xs font-bold text-[#111116]">Resumen del flujo comercial</h3>
            <p className="mt-1 text-[11px] leading-5 text-[#55545F]">
              Cada columna muestra cuántas oportunidades contiene y su valor acumulado. El importe inicial es 500 €, pero puedes editarlo desde el detalle de cada oportunidad.
            </p>
          </div>
        </div>
      </div>

      <KanbanBoard initialItems={items as any} />
    </div>
  );
}
