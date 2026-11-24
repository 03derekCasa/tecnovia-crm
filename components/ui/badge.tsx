import { clsx } from "clsx";
import { Check, CircleDot, Clock3, Minus, X, AlertTriangle, Send, CalendarX, PackageCheck, Truck, FileText, FileUp } from "lucide-react";

const STATUS_STYLES: Record<string, { wrap: string; icon: any }> = {
  NEW: { wrap: "crm-status-brand", icon: CircleDot },
  IN_PROGRESS: { wrap: "crm-status-amber", icon: Clock3 },
  CONTACTED: { wrap: "crm-status-neutral", icon: Check },
  COMPLETED: { wrap: "crm-status-lime", icon: Check },
  CANCELLED: { wrap: "crm-status-clay", icon: X },
  PENDING: { wrap: "crm-status-amber", icon: Clock3 },
  APPROVED: { wrap: "crm-status-lime", icon: Check },
  REJECTED: { wrap: "crm-status-clay", icon: X },
  ACCEPTED: { wrap: "crm-status-lime", icon: Check },
  DECLINED: { wrap: "crm-status-clay", icon: X },
  DRAFT: { wrap: "crm-status-neutral", icon: Minus },
  PUBLISHED: { wrap: "crm-status-lime", icon: Check },
  QUALIFIED: { wrap: "crm-status-brand", icon: Check },
  PROPOSITION: { wrap: "crm-status-amber", icon: Clock3 },
  WON: { wrap: "crm-status-lime", icon: Check },
  LOST: { wrap: "crm-status-clay", icon: X },
  HIRED: { wrap: "crm-status-lime", icon: Check },
  INTERVIEW: { wrap: "crm-status-amber", icon: Clock3 },
  OFFER: { wrap: "crm-status-brand", icon: CircleDot },
  OVERDUE: { wrap: "crm-status-clay", icon: AlertTriangle },
  SENT: { wrap: "crm-status-amber", icon: Send },
  EXPIRED: { wrap: "crm-status-clay", icon: CalendarX },
  CONFIRMED: { wrap: "crm-status-lime", icon: Check },
  PROCESSING: { wrap: "crm-status-amber", icon: Clock3 },
  READY: { wrap: "crm-status-brand", icon: PackageCheck },
  DELIVERED: { wrap: "crm-status-lime", icon: Truck },
  PARTIALLY_INVOICED: { wrap: "crm-status-amber", icon: CircleDot },
  INVOICED: { wrap: "crm-status-lime", icon: Check },
  ISSUED: { wrap: "crm-status-neutral", icon: FileText },
  PARTIALLY_PAID: { wrap: "crm-status-amber", icon: Clock3 },
  PAID: { wrap: "crm-status-lime", icon: Check },
  ACTIVE: { wrap: "crm-status-lime", icon: Check },
  INACTIVE: { wrap: "crm-status-neutral", icon: Minus },
  LOW_STOCK: { wrap: "crm-status-amber", icon: AlertTriangle },
  IMPORTED: { wrap: "crm-status-brand", icon: FileUp },
};

export const STATUS_LABELS: Record<string, string> = {
  NEW: "Nueva",
  IN_PROGRESS: "En progreso",
  CONTACTED: "Contactado",
  COMPLETED: "Completada",
  CANCELLED: "Cancelada",
  PENDING: "Pendiente",
  APPROVED: "Aprobada",
  REJECTED: "Rechazada",
  ACCEPTED: "Aceptada",
  DECLINED: "Rechazada",
  DRAFT: "Borrador",
  PUBLISHED: "Publicada",
  QUALIFIED: "Cualificada",
  PROPOSITION: "Propuesta",
  WON: "Ganada",
  LOST: "Perdida",
  HIRED: "Contratado",
  INTERVIEW: "Entrevista",
  OFFER: "Oferta",
  OVERDUE: "Vencida",
  SENT: "Enviado",
  EXPIRED: "Caducado",
  CONFIRMED: "Confirmado",
  PROCESSING: "En preparación",
  READY: "Listo",
  DELIVERED: "Entregado",
  PARTIALLY_INVOICED: "Facturado parcial",
  INVOICED: "Facturado",
  ISSUED: "Emitida",
  PARTIALLY_PAID: "Pago parcial",
  PAID: "Pagada",
  ACTIVE: "Activo",
  INACTIVE: "Inactivo",
  LOW_STOCK: "Stock bajo",
  IMPORTED: "Importada",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const style = STATUS_STYLES[status] ?? { wrap: "crm-status-neutral", icon: CircleDot };
  const Icon = style.icon;
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold", style.wrap)}>
      <Icon size={11} strokeWidth={2.2} aria-hidden="true" />
      {label ?? STATUS_LABELS[status] ?? status}
    </span>
  );
}
