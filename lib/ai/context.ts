import { buildBriefingMemory, type BriefingMemory, type PreviousBriefing } from "@/lib/ai/memory";
import type { BriefingMetrics, EntityType, RefTarget } from "@/lib/ai/schemas";
import type { AttentionItem } from "@/lib/sales/attention";
import type { SalesReport } from "@/lib/sales/report";

const LIST_CAP = 10;
/** Also the size the loader asks for, so a full list means it was probably cut. */
export const ATTENTION_CAP = 25;
const TOP_CUSTOMERS = 5;

export type ContextSources = {
  today: string;
  report: SalesReport;
  attention: AttentionItem[];
  salesToday: { count: number; total: string };
  recentPayments: {
    count: number;
    total: string;
    items: { invoice_id: string; invoice_number: string; customer_name: string | null; amount: string; payment_date: string }[];
  };
  /** `count` and `total` cover every accepted quote in the window; `items` is the capped top list. */
  acceptedQuotes: {
    count: number;
    total: string;
    items: { id: string; number: string; customer_name: string | null; total: string; accepted_at: string }[];
  };
  /** Full number of stale opportunities; `staleOpportunities` is capped. */
  staleOpportunitiesCount: number;
  staleOpportunities: { id: string; title: string; stage: string; value: string; request_id: string | null; days_idle: number }[];
  lowStock: { id: string; name: string; sku: string | null; stock_quantity: string; minimum_stock: string }[];
  /** Previous global briefings, newest first. */
  history: PreviousBriefing[];
};

type WithRef<T> = T & { ref: string | null };

/** Fixed windows of each figure, so the model does not call a 7-day figure "today". */
const PERIODS = {
  sales_today: "hoy",
  sales_month: "mes en curso",
  recent_payments: "últimos 7 días",
  accepted_quotes: "últimos 7 días",
  stale_opportunities: "sin cambios desde hace 7 días o más",
  average_ticket: "últimos 12 meses",
  conversion_rate: "últimos 12 meses",
} as const;

export type DailySalesContext = {
  date: string;
  periods: typeof PERIODS;
  metrics: BriefingMetrics;
  attention: { ref: string | null; kind: AttentionItem["kind"]; label: string; detail: string; amount: string | null }[];
  /** True when the source filled the cap, so more items may be pending than listed. */
  attention_truncated: boolean;
  recent_payments: { count: number; total: string; items: WithRef<ContextSources["recentPayments"]["items"][number]>[] };
  accepted_quotes: { count: number; total: string; items: WithRef<ContextSources["acceptedQuotes"]["items"][number]>[] };
  stale_opportunities: WithRef<ContextSources["staleOpportunities"][number]>[];
  low_stock: WithRef<ContextSources["lowStock"][number]>[];
  top_customers: { name: string; invoiced: string }[];
  counts: {
    attention: number;
    recent_payments: number;
    accepted_quotes: number;
    stale_opportunities: number;
    low_stock: number;
  };
  memory: BriefingMemory | null;
};

/**
 * Ref key prefix -> record page. A ref is `<prefix>:<id>` and its url `<base>/<id>`; attention hrefs are
 * parsed with the same table, so the key and the url of a record never drift apart.
 */
const REF_ROUTES = {
  invoice: { entityType: "invoice", base: "/sales/invoices" },
  quote: { entityType: "quote", base: "/sales/quotes" },
  order: { entityType: "order", base: "/sales/orders" },
  product: { entityType: "product", base: "/sales/products" },
  "customer:contact": { entityType: "customer", base: "/sales/customers/contact" },
  "customer:company": { entityType: "customer", base: "/sales/customers/company" },
  "opportunity-request": { entityType: "opportunity", base: "/requests" },
} as const satisfies Record<string, { entityType: EntityType; base: string }>;
type RoutePrefix = keyof typeof REF_ROUTES;
const ROUTE_PREFIXES = Object.keys(REF_ROUTES) as RoutePrefix[];
/** Opportunities without a request have no page of their own. */
const OPPORTUNITY_PREFIX = "opportunity";
const OPPORTUNITIES_URL = "/opportunities";

const routeTarget = (prefix: RoutePrefix, id: string): RefTarget => ({
  entity_type: REF_ROUTES[prefix].entityType,
  entity_id: id,
  url: `${REF_ROUTES[prefix].base}/${id}`,
});

/** The single id segment after `head`, or null. */
const idAfter = (value: string, head: string): string | null => {
  const id = value.slice(head.length);
  return value.startsWith(head) && /^[^/:]+$/.test(id) ? id : null;
};

/** Rebuilds the target of a ref key, e.g. one stored in a previous briefing. */
export function refTargetFromKey(ref: string): RefTarget | null {
  for (const prefix of ROUTE_PREFIXES) {
    const id = idAfter(ref, `${prefix}:`);
    if (id) return routeTarget(prefix, id);
  }
  const id = idAfter(ref, `${OPPORTUNITY_PREFIX}:`);
  return id ? { entity_type: "opportunity", entity_id: id, url: OPPORTUNITIES_URL } : null;
}

export function buildDailySalesContext(s: ContextSources) {
  const refs = new Map<string, RefTarget>();
  const register = (key: string, target: RefTarget): string => {
    refs.set(key, target);
    return key;
  };

  const registerRoute = (prefix: RoutePrefix, id: string) => register(`${prefix}:${id}`, routeTarget(prefix, id));

  const refFromHref = (href: string): string | null => {
    for (const prefix of ROUTE_PREFIXES) {
      const id = idAfter(href, `${REF_ROUTES[prefix].base}/`);
      if (id) return registerRoute(prefix, id);
    }
    return null;
  };

  const k = s.report.kpis;
  const metrics: BriefingMetrics = {
    sales_today: s.salesToday.total,
    sales_today_count: s.salesToday.count,
    sales_month: k.invoiced_this_month,
    pending_quotes: k.open_quotes_count,
    pending_quotes_value: k.open_quotes_value,
    pending_invoice_amount: k.orders_to_invoice_value,
    orders_to_invoice: k.orders_to_invoice_count,
    unpaid_amount: k.receivable_value,
    overdue_amount: k.overdue_value,
    overdue_count: k.overdue_count,
    average_ticket: k.average_ticket,
    conversion_rate: k.conversion_rate,
  };

  const context: Omit<DailySalesContext, "memory"> = {
    date: s.today,
    periods: PERIODS,
    metrics,
    attention: s.attention.slice(0, ATTENTION_CAP).map((a) => ({
      ref: refFromHref(a.href),
      kind: a.kind,
      label: a.label,
      detail: a.detail,
      amount: a.amount ?? null,
    })),
    attention_truncated: s.attention.length >= ATTENTION_CAP,
    recent_payments: {
      count: s.recentPayments.count,
      total: s.recentPayments.total,
      items: s.recentPayments.items.slice(0, LIST_CAP).map((p) => ({
        ...p,
        ref: registerRoute("invoice", p.invoice_id),
      })),
    },
    accepted_quotes: {
      count: s.acceptedQuotes.count,
      total: s.acceptedQuotes.total,
      items: s.acceptedQuotes.items.slice(0, LIST_CAP).map((q) => ({
        ...q,
        ref: registerRoute("quote", q.id),
      })),
    },
    stale_opportunities: s.staleOpportunities.slice(0, LIST_CAP).map((o) => ({
      ...o,
      ref: register(`${OPPORTUNITY_PREFIX}:${o.id}`, {
        entity_type: "opportunity",
        entity_id: o.id,
        url: o.request_id ? routeTarget("opportunity-request", o.request_id).url : OPPORTUNITIES_URL,
      }),
    })),
    low_stock: s.lowStock.slice(0, LIST_CAP).map((p) => ({
      ...p,
      ref: registerRoute("product", p.id),
    })),
    top_customers: s.report.by_customer.slice(0, TOP_CUSTOMERS).map((c) => ({ name: c.name, invoiced: c.invoiced })),
    counts: {
      attention: s.attention.length,
      recent_payments: s.recentPayments.count,
      accepted_quotes: s.acceptedQuotes.count,
      stale_opportunities: s.staleOpportunitiesCount,
      low_stock: s.lowStock.length,
    },
  };

  const memory = buildBriefingMemory({ context, metrics }, s.history);
  // Resolved items left today's lists, so their links are rebuilt from the stored ref.
  for (const { ref } of memory?.resolved ?? []) {
    const target = refTargetFromKey(ref);
    if (target) register(ref, target);
  }

  return { context: { ...context, memory }, refs, metrics };
}
