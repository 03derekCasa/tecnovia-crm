import Link from "next/link";
import { notFound } from "next/navigation";
import { getRequestById, getRequestLandingOrigin, requestOriginLabel } from "@/lib/services/requests";
import { listContacts } from "@/lib/services/contacts";
import { getOpportunityByRequestId } from "@/lib/services/opportunities";
import { listQuotesForOpportunity } from "@/lib/services/sales/quotes";
import { formatMoney } from "@/lib/sales/money";
import { QUOTE_STATUS_LABELS, effectiveQuoteStatus } from "@/lib/sales/status";
import { StatusBadge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { SectionTabs } from "@/components/navigation/section-tabs";
import { SearchSelect } from "@/components/forms/search-select";
import { SubmitButton } from "@/components/forms/submit-button";
import { format } from "date-fns";
import {
  updateRequestAction,
  createContactFromRequestAction,
  linkRequestContactAction,
  convertRequestToOpportunityAction,
  updateOpportunityFromRequestAction,
} from "./actions";
import {
  Mail,
  Phone,
  Building2,
  UserRound,
  CalendarDays,
  MessageSquareText,
  UserPlus,
  Link2,
  KanbanSquare,
  ShieldCheck,
  CheckCircle2,
  Euro,
  NotebookPen,
  Percent,
  ArrowUpRight,
  RotateCcw,
  FileText,
  Plus,
} from "lucide-react";

const STATUSES = [
  ["NEW", "Nueva"],
  ["IN_PROGRESS", "En progreso"],
  ["CONTACTED", "Contactado"],
  ["COMPLETED", "Completada"],
  ["CANCELLED", "Cancelada"],
];

const STAGE_LABELS: Record<string, string> = {
  NEW: "Nueva",
  QUALIFIED: "Cualificada",
  PROPOSITION: "Propuesta",
  WON: "Ganada",
  LOST: "Perdida",
};

function money(value: number | string | null | undefined) {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

export default async function RequestDetailPage(
  props: {
    params: Promise<{ id: string }>;
    searchParams?: Promise<{ opportunitySaved?: string; opportunityCreated?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const [request, contacts, opportunity] = await Promise.all([
    getRequestById(params.id),
    listContacts(),
    getOpportunityByRequestId(params.id),
  ]);

  if (!request) notFound();

  const landing =
    request.source === "landing" && request.source_ref ? await getRequestLandingOrigin(request.source_ref) : null;
  const quotes = opportunity ? await listQuotesForOpportunity(opportunity.id) : [];

  const contact = request.contacts as any;
  const company = request.companies as any;
  const leadName = `${request.lead_first_name || ""} ${request.lead_last_name || ""}`.trim();

  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: "Solicitudes web", href: "/requests" }, { label: request.subject }]} />

      <section className="crm-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[10px] text-muted">
              <CalendarDays size={12} />
              {format(new Date(request.created_at), "dd/MM/yyyy · HH:mm")}
              <span>·</span>
              <span>
                {request.source === "landing" ? (
                  <>
                    Origen: landing
                    {landing && (
                      <>
                        {" "}
                        {landing.published ? (
                          <a
                            href={`/p/${landing.slug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-bold text-ink hover:text-brand-600"
                          >
                            {landing.publicName}
                          </a>
                        ) : (
                          <span className="font-bold text-ink">{landing.publicName}</span>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  requestOriginLabel(request.source)
                )}
              </span>
              {!request.contact_id && (
                <>
                  <span>·</span>
                  <span className="font-bold text-attention-700">Posible cliente sin añadir a contactos</span>
                </>
              )}
            </div>
            <h2 className="max-w-3xl text-xl font-bold tracking-[-.035em] text-ink sm:text-2xl">
              {request.subject}
            </h2>
          </div>
          <StatusBadge status={request.status} />
        </div>
        <div className="mt-5 -mx-5 -mb-5 sm:-mx-6 sm:-mb-6">
          <SectionTabs items={[{ label: "Solicitud", href: "#solicitud", active: true }, { label: "Oportunidad", href: "#oportunidad" }, { label: "Remitente", href: "#remitente" }]} />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.3fr_.7fr]">
        <div className="space-y-4">
          <section id="solicitud" className="crm-card scroll-mt-24 rounded-2xl p-5">
            <div className="flex items-center gap-2">
              <MessageSquareText size={15} className="text-brand-600" />
              <h3 className="text-xs font-bold text-ink">Mensaje recibido</h3>
            </div>
            <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-secondary">{request.message}</p>
          </section>

          {!contact && (
            <section className="crm-card rounded-2xl border-attention-100 p-5">
              <div className="flex items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-attention-50 text-attention-700">
                  <UserPlus size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs font-bold text-ink">Decide qué hacer con este posible cliente</h3>
                  <p className="mt-1 text-[11px] leading-5 text-secondary">
                    La solicitud no crea contactos automáticamente. Puedes añadir esta persona usando los datos recibidos o vincularla a un contacto existente.
                  </p>

                  <div className="mt-4 grid gap-3 lg:grid-cols-2">
                    <form
                      action={createContactFromRequestAction.bind(null, request.id)}
                      className="rounded-xl border border-line-strong bg-card p-3"
                    >
                      <p className="text-[10px] font-bold uppercase tracking-[.1em] text-muted">Crear / reutilizar por email</p>
                      <p className="mt-1 text-xs font-semibold text-ink">{leadName || "Posible cliente"}</p>
                      <p className="text-[10px] text-secondary">{request.lead_email || "Sin email"}</p>
                      <button className="mt-3 inline-flex items-center gap-2 rounded-xl bg-ink px-3 py-2 text-[11px] font-semibold text-white hover:bg-ink-hover">
                        <UserPlus size={13} /> Añadir a contactos
                      </button>
                    </form>

                    <form
                      action={linkRequestContactAction.bind(null, request.id)}
                      className="rounded-xl border border-line-strong bg-white p-3"
                    >
                      <p className="mb-3 text-[10px] font-bold uppercase tracking-[.1em] text-muted">Vincular existente</p>
                      <SearchSelect
                        name="contactId"
                        label="Contacto"
                        required
                        allowEmpty={false}
                        placeholder="Escribe un nombre o email…"
                        options={contacts.map((c: any) => ({
                          value: c.id,
                          label: `${c.first_name} ${c.last_name || ""}`.trim(),
                          meta: c.email,
                        }))}
                        createLabel="Crear contacto manualmente"
                        onCreateHref="/contacts/new"
                      />
                      <button className="mt-3 inline-flex items-center gap-2 rounded-xl border border-line-strong bg-white px-3 py-2 text-[11px] font-semibold text-secondary hover:bg-card">
                        <Link2 size={13} /> Vincular contacto
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            </section>
          )}

          <form action={updateRequestAction.bind(null, request.id)} className="crm-card space-y-5 rounded-2xl p-5">
            <div>
              <h3 className="text-xs font-bold text-ink">Gestión de la solicitud</h3>
              <p className="mt-0.5 text-[10px] text-muted">Actualiza el estado y deja contexto general para el equipo.</p>
            </div>
            <div className="max-w-2xl space-y-4">
              <div>
                <label className="crm-label" htmlFor="request-status">Estado</label>
                <select
                  id="request-status"
                  name="status"
                  defaultValue={request.status}
                  className="crm-field"
                >
                  {STATUSES.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <div className="">
                <label className="crm-label" htmlFor="request-notes">Notas internas de la solicitud</label>
                <textarea
                  id="request-notes"
                  name="notes"
                  defaultValue={request.notes || ""}
                  rows={5}
                  placeholder="Añade contexto general, próximos pasos o acuerdos..."
                  className="crm-field"
                />
              </div>
            </div>
            <SubmitButton pendingText="Guardando solicitud…">Guardar cambios</SubmitButton>
          </form>

          {opportunity ? (
            <form
              action={updateOpportunityFromRequestAction.bind(null, request.id, opportunity.id)}
              id="oportunidad"
              className="crm-card scroll-mt-24 space-y-5 rounded-2xl p-5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <KanbanSquare size={15} className="text-brand-700" />
                    <h3 className="text-xs font-bold text-ink">Información de la oportunidad</h3>
                  </div>
                  <p className="mt-1 text-[10px] text-muted">
                    Esta oportunidad se creó automáticamente desde la solicitud con un importe base de 500 €.
                  </p>
                </div>
                <Link
                  href="/opportunities"
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-600 hover:text-brand-700"
                >
                  Ver en Kanban <ArrowUpRight size={11} />
                </Link>
              </div>

              {(searchParams?.opportunitySaved === "1" || searchParams?.opportunityCreated === "1") && (
                <div className="flex items-center gap-2 rounded-xl bg-success-50 px-3 py-2 text-[10px] font-semibold text-success-700">
                  <CheckCircle2 size={13} />
                  {searchParams?.opportunityCreated === "1" ? "Oportunidad creada correctamente." : "Oportunidad actualizada correctamente."}
                </div>
              )}

              <div className="max-w-2xl space-y-4">
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold text-secondary">
                    <Euro size={11} /> Importe estimado
                  </label>
                  <div className="relative">
                    <input
                      name="value"
                      type="number"
                      min="0"
                      step="0.01"
                      defaultValue={Number(opportunity.value ?? 500)}
                      className="h-10 w-full rounded-xl border border-line-strong bg-white px-3 pr-8 text-xs font-semibold text-ink outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-muted">€</span>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold text-secondary">
                    <Percent size={11} /> Probabilidad
                  </label>
                  <input
                    name="probability"
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    defaultValue={Number(opportunity.probability ?? 10)}
                    className="h-10 w-full rounded-xl border border-line-strong bg-white px-3 text-xs text-secondary outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                  />
                </div>

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold text-secondary">
                    <CalendarDays size={11} /> Cierre estimado
                  </label>
                  <input
                    name="expectedCloseDate"
                    type="date"
                    defaultValue={opportunity.expected_close_date || ""}
                    className="h-10 w-full rounded-xl border border-line-strong bg-white px-3 text-xs text-secondary outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                  />
                </div>

                <div className="">
                  <label className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold text-secondary">
                    <NotebookPen size={11} /> Notas / apuntes de la oportunidad
                  </label>
                  <textarea
                    name="opportunityNotes"
                    rows={6}
                    defaultValue={opportunity.notes || ""}
                    placeholder="Ej. Presupuesto hablado, necesidades concretas, próxima llamada, objeciones, decisiones pendientes..."
                    className="w-full resize-y rounded-xl border border-line-strong bg-white px-3 py-2.5 text-xs leading-5 text-secondary outline-none placeholder:text-muted focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft pt-4">
                <div className="text-[10px] text-muted">
                  Etapa actual: <strong className="text-secondary">{STAGE_LABELS[opportunity.stage] || opportunity.stage}</strong>
                  <span className="mx-2">·</span>
                  Valor actual: <strong className="text-secondary">{money(opportunity.value)}</strong>
                </div>
                <SubmitButton pendingText="Guardando oportunidad…">Guardar oportunidad</SubmitButton>
              </div>
            </form>
          
          ) : (
            <section id="oportunidad" className="crm-card scroll-mt-24 rounded-2xl border border-clay-100 bg-clay-50 p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <RotateCcw size={15} className="text-clay-700" />
                    <h3 className="text-xs font-bold text-ink">Oportunidad fuera del pipeline</h3>
                  </div>
                  <p className="mt-1 max-w-2xl text-[10px] leading-5 text-secondary">
                    La solicitud sigue guardada, pero su oportunidad fue eliminada. Puedes volver a crearla en cualquier momento con el valor base de 500 €.
                  </p>
                </div>
                <form action={convertRequestToOpportunityAction.bind(null, request.id)} className="flex items-center gap-2">
                  <input type="hidden" name="value" value="500" />
                  <SubmitButton variant="danger" pendingText="Restaurando…"><RotateCcw size={12} /> Restaurar oportunidad</SubmitButton>
                </form>
              </div>
            </section>
          )}

          {opportunity && (
            <section id="presupuestos" className="crm-card scroll-mt-24 space-y-4 rounded-2xl p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-center gap-2">
                  <FileText size={15} className="text-brand-700" />
                  <h3 className="text-xs font-bold text-ink">Presupuestos</h3>
                </div>
                <Link
                  href={`/sales/quotes/new?opportunityId=${opportunity.id}`}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] bg-ink px-4 text-xs font-bold text-white hover:bg-ink-hover"
                >
                  <Plus size={13} aria-hidden="true" /> Crear presupuesto
                </Link>
              </div>
              {quotes.length === 0 ? (
                <p className="text-[11px] text-secondary">Esta oportunidad todavía no tiene presupuesto.</p>
              ) : (
                <ul className="divide-y divide-line-soft">
                  {quotes.map((quote) => {
                    const status = effectiveQuoteStatus(quote);
                    return (
                      <li key={quote.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-xs text-secondary">
                        <span>Presupuesto:</span>
                        <Link href={`/sales/quotes/${quote.id}`} className="font-bold text-ink hover:text-brand-600">{quote.number}</Link>
                        <span aria-hidden="true">·</span>
                        <StatusBadge status={status} label={QUOTE_STATUS_LABELS[status]} />
                        <span aria-hidden="true">·</span>
                        <span>Total: <strong className="text-ink">{formatMoney(quote.total)}</strong></span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </div>

        <div className="space-y-4">
          <section id="remitente" className="crm-card scroll-mt-24 rounded-2xl p-5">
            <div className="flex items-center gap-2">
              <UserRound size={15} className="text-brand-600" />
              <h3 className="text-xs font-bold text-ink">Remitente</h3>
            </div>
            {contact ? (
              <>
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[9px] font-bold text-brand-700">
                  <ShieldCheck size={11} /> Contacto del CRM
                </div>
                <Link href={`/contacts/${contact.id}`} className="mt-3 block text-sm font-bold text-ink hover:text-brand-600">
                  {contact.first_name} {contact.last_name}
                </Link>
                <a href={`mailto:${contact.email}`} className="mt-3 flex items-center gap-2 text-xs text-secondary hover:text-ink">
                  <Mail size={13} /> {contact.email}
                </a>
                <p className="mt-2 flex items-center gap-2 text-xs text-secondary"><Phone size={13} /> {contact.phone || "Sin teléfono"}</p>
              </>
            ) : (
              <>
                <p className="mt-4 text-sm font-bold text-ink">{leadName || "Posible cliente"}</p>
                <a href={request.lead_email ? `mailto:${request.lead_email}` : undefined} className="mt-3 flex items-center gap-2 text-xs text-secondary">
                  <Mail size={13} /> {request.lead_email || "Sin email"}
                </a>
                <p className="mt-2 flex items-center gap-2 text-xs text-secondary"><Phone size={13} /> {request.lead_phone || "Sin teléfono"}</p>
                <p className="mt-2 flex items-center gap-2 text-xs text-secondary"><Building2 size={13} /> {request.lead_company_name || "Sin empresa indicada"}</p>
              </>
            )}
          </section>

          {company && (
            <section className="crm-card rounded-2xl p-5">
              <div className="flex items-center gap-2"><Building2 size={15} className="text-brand-700" /><h3 className="text-xs font-bold text-ink">Empresa</h3></div>
              <Link href={`/companies/${company.id}`} className="mt-4 block text-sm font-bold text-ink hover:text-brand-600">{company.name}</Link>
              <p className="mt-1 text-[10px] text-muted">Cuenta asociada a la solicitud</p>
            </section>
          )}

          <section className="crm-card rounded-2xl p-5">
            <div className="flex items-center gap-2">
              <KanbanSquare size={15} className="text-brand-700" />
              <h3 className="text-xs font-bold text-ink">Pipeline comercial</h3>
            </div>

            {opportunity ? (
              <>
                <div className="mt-4 rounded-xl bg-brand-50/70 p-3 ring-1 ring-brand-100">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[9px] font-bold uppercase tracking-[.1em] text-brand-700">Oportunidad activa</p>
                      <p className="mt-1 text-lg font-bold tracking-[-.03em] text-ink">{money(opportunity.value)}</p>
                    </div>
                    <span className="rounded-full bg-white px-2.5 py-1 text-[9px] font-bold text-brand-700 ring-1 ring-brand-100">
                      {STAGE_LABELS[opportunity.stage] || opportunity.stage}
                    </span>
                  </div>
                </div>
                <p className="mt-3 text-[10px] leading-5 text-secondary">
                  Para editar el importe o añadir apuntes utiliza la sección “Información de la oportunidad” de esta misma página.
                </p>
                <Link href="/opportunities" className="mt-3 inline-flex items-center gap-1.5 text-[10px] font-bold text-brand-600">
                  <KanbanSquare size={12} /> Abrir Kanban
                </Link>
              </>
            ) : (
              <>
                <p className="mt-2 text-[11px] leading-5 text-secondary">
                  Esta solicitud todavía no tiene una oportunidad asociada. Esto solo debería ocurrir antes de ejecutar la migración 0004.
                </p>
                <form action={convertRequestToOpportunityAction.bind(null, request.id)} className="mt-3 flex gap-2">
                  <input
                    name="value"
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue="500"
                    className="h-9 min-w-0 flex-1 rounded-xl border border-line-strong px-3 text-[11px] outline-none focus:border-brand-500"
                  />
                  <button className="inline-flex items-center gap-1.5 rounded-xl bg-brand-50 px-3 text-[10px] font-bold text-brand-700 hover:bg-brand-100">
                    <KanbanSquare size={12} /> Crear
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
