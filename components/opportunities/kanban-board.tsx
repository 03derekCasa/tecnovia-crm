"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  GripVertical,
  Building2,
  UserRound,
  CalendarDays,
  Sparkles,
  Trash2,
  ArrowUpRight,
  NotebookPen,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

const STAGES = [
  { id: "NEW", label: "Nueva", tint: "bg-[#111116]", bar: "bg-[#111116]" },
  { id: "QUALIFIED", label: "Cualificada", tint: "bg-brand-500", bar: "bg-brand-500" },
  { id: "PROPOSITION", label: "Propuesta", tint: "bg-attention-500", bar: "bg-attention-500" },
  { id: "WON", label: "Ganada", tint: "bg-success-700", bar: "bg-success-700" },
  { id: "LOST", label: "Perdida", tint: "bg-clay-500", bar: "bg-clay-500" },
] as const;

type Opportunity = {
  id: string;
  title: string;
  stage: string;
  value: number | string;
  currency: string;
  probability: number;
  request_id?: string | null;
  notes?: string | null;
  expected_close_date?: string | null;
  contacts?: { first_name?: string; last_name?: string; email?: string } | null;
  companies?: { name?: string } | null;
  owner?: { first_name?: string; last_name?: string; email?: string } | null;
};

function formatMoney(value: number | string, currency = "EUR") {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

export function KanbanBoard({ initialItems }: { initialItems: Opportunity[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [query, setQuery] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const suppressOpenRef = useRef(false);

  useEffect(() => {
    setItems(initialItems);
  }, [initialItems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(item =>
      [
        item.title,
        item.companies?.name,
        item.contacts?.first_name,
        item.contacts?.last_name,
        item.contacts?.email,
        item.notes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [items, query]);

  function openDetails(item: Opportunity) {
    if (suppressOpenRef.current || !item.request_id) return;
    router.push(`/requests/${item.request_id}`);
  }

  async function move(id: string, stage: string) {
    const before = items;
    setItems(current => current.map(item => item.id === id ? { ...item, stage } : item));
    setSaving(id);
    try {
      const response = await fetch(`/api/opportunities/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage }),
      });
      if (!response.ok) throw new Error("No se pudo guardar");
      const stageLabel = STAGES.find(item => item.id === stage)?.label ?? stage;
      toast.success(`Oportunidad movida a ${stageLabel}`);
      router.refresh();
    } catch (error) {
      console.error(error);
      setItems(before);
      toast.error("No se pudo mover la oportunidad. Se ha restaurado su etapa anterior.");
    } finally {
      setSaving(null);
      setDraggingId(null);
    }
  }

  async function remove(id: string, title: string) {
    const before = items;
    setDeleting(id);
    setItems(current => current.filter(item => item.id !== id));

    try {
      const response = await fetch(`/api/opportunities/${id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("No se pudo eliminar");
      toast.success(`“${title}” se ha quitado del pipeline`, { description: "La solicitud web sigue guardada y puede restaurar la oportunidad." });
      router.refresh();
    } catch (error) {
      console.error(error);
      setItems(before);
      toast.error("No se pudo eliminar la oportunidad. Inténtalo de nuevo.");
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="crm-card flex flex-col gap-3 rounded-2xl p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-[#F4F4F8] px-3 lg:max-w-xl">
          <Search size={15} className="text-[#8A8996]" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Buscar oportunidad, empresa, contacto o nota…"
            className="min-w-0 flex-1 bg-transparent py-2.5 text-xs outline-none placeholder:text-[#8A8996]"
          />
        </div>
        <div className="flex items-center gap-2 text-[10px] text-[#8A8996]">
          <Sparkles size={13} className="text-brand-600" />
          Arrastra para mover · Haz clic para abrir el detalle completo
        </div>
      </div>

      <div className="overflow-x-auto pb-3">
        <div className="grid min-w-[1340px] grid-cols-5 gap-3">
          {STAGES.map(stage => {
            const stageItems = filtered.filter(item => item.stage === stage.id);
            const stageTotal = stageItems.reduce((sum, item) => sum + Number(item.value || 0), 0);

            return (
              <section
                key={stage.id}
                onDragOver={e => e.preventDefault()}
                onDrop={() => draggingId && move(draggingId, stage.id)}
                className={clsx(
                  "min-h-[560px] rounded-2xl border border-[#D2D1DD] bg-[#F4F4F8] p-2.5 transition-colors",
                  draggingId && "hover:border-brand-200 hover:bg-brand-50/30"
                )}
              >
                <div className="mb-3 px-1">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className={clsx("h-2 w-2 rounded-full", stage.tint)} />
                        <h3 className="text-xs font-bold text-[#111116]">{stage.label}</h3>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-bold text-[#55545F]">{stageItems.length}</span>
                      </div>
                      <p className="mt-1.5 text-[10px] text-[#8A8996]">Ingresos esperados</p>
                    </div>
                    <p className="text-[11px] font-bold text-[#55545F]">{formatMoney(stageTotal)}</p>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#E3E2EC]">
                    <div
                      className={clsx("h-full rounded-full", stage.bar)}
                      style={{ width: `${Math.min(100, Math.max(14, stageItems.length * 18))}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-2.5">
                  {stageItems.map(item => (
                    <article
                      key={item.id}
                      draggable
                      role={item.request_id ? "link" : undefined}
                      tabIndex={item.request_id ? 0 : -1}
                      onClick={() => openDetails(item)}
                      onKeyDown={event => {
                        if (!item.request_id) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openDetails(item);
                        }
                      }}
                      onDragStart={() => {
                        suppressOpenRef.current = true;
                        setDraggingId(item.id);
                      }}
                      onDragEnd={() => {
                        setDraggingId(null);
                        // Evita que el click generado al terminar de arrastrar abra el detalle.
                        window.setTimeout(() => {
                          suppressOpenRef.current = false;
                        }, 180);
                      }}
                      className={clsx(
                        "group rounded-xl border border-[#D2D1DD] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,.03)] transition-all hover:-translate-y-0.5 hover:border-[#D2D1DD] hover:shadow-soft",
                        item.request_id ? "cursor-pointer focus:outline-none focus:ring-2 focus:ring-brand-200" : "cursor-grab",
                        draggingId === item.id && "opacity-50",
                        (saving === item.id || deleting === item.id) && "animate-pulse"
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h4 className="truncate text-xs font-bold text-[#111116]">{item.title}</h4>
                          <p className="mt-1 text-sm font-bold tracking-[-.02em] text-[#55545F]">{formatMoney(item.value, item.currency)}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <span onClick={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}>
                            <ConfirmDialog
                              title={`¿Quitar “${item.title}” del pipeline?`}
                              description="Se eliminará la oportunidad, pero la solicitud web seguirá guardada. Podrás volver a crear la oportunidad desde Solicitudes web."
                              confirmLabel="Quitar del pipeline"
                              onConfirm={() => remove(item.id, item.title)}
                              trigger={
                                <button
                                  type="button"
                                  draggable={false}
                                  disabled={deleting === item.id}
                                  title="Eliminar oportunidad"
                                  aria-label={`Eliminar ${item.title}`}
                                  className="grid h-7 w-7 place-items-center rounded-lg text-[#8A8996] transition hover:bg-clay-50 hover:text-clay-700 disabled:opacity-50"
                                >
                                  <Trash2 size={13} />
                                </button>
                              }
                            />
                          </span>
                          <GripVertical size={15} className="text-[#8A8996] transition-colors group-hover:text-[#55545F]" />
                        </div>
                      </div>

                      <div className="mt-3 space-y-1.5 text-[10px] text-[#55545F]">
                        <p className="flex items-center gap-1.5">
                          <Building2 size={11} className="text-[#8A8996]" />
                          {item.companies?.name || "Sin empresa"}
                        </p>
                        <p className="flex items-center gap-1.5">
                          <UserRound size={11} className="text-[#8A8996]" />
                          {item.contacts
                            ? `${item.contacts.first_name || ""} ${item.contacts.last_name || ""}`.trim() || item.contacts.email
                            : "Sin contacto"}
                        </p>
                        {item.expected_close_date && (
                          <p className="flex items-center gap-1.5">
                            <CalendarDays size={11} className="text-[#8A8996]" />
                            Cierre {new Date(item.expected_close_date).toLocaleDateString("es-ES")}
                          </p>
                        )}
                        {item.notes && (
                          <p className="flex items-center gap-1.5 text-brand-700">
                            <NotebookPen size={11} /> Con apuntes
                          </p>
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between border-t border-[#E3E2EC] pt-2.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-[#F4F4F8] px-2 py-1 text-[9px] font-bold text-[#55545F]">{item.probability}% prob.</span>
                          {item.request_id && (
                            <span className="inline-flex items-center gap-1 text-[9px] font-bold text-brand-600 opacity-70 transition group-hover:opacity-100">
                              Abrir <ArrowUpRight size={10} />
                            </span>
                          )}
                        </div>
                        <span className="grid h-6 w-6 place-items-center rounded-lg bg-[#111116] text-[8px] font-bold text-white">
                          {(item.owner?.first_name?.[0] || item.owner?.email?.[0] || "T").toUpperCase()}
                        </span>
                      </div>
                    </article>
                  ))}

                  {stageItems.length === 0 && (
                    <div className="grid min-h-28 place-items-center rounded-xl border border-dashed border-[#D2D1DD] bg-white px-4 text-center text-[10px] text-[#8A8996]">
                      Suelta una oportunidad aquí
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
