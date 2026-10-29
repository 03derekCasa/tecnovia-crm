import type { BriefingMetrics, EntityType, RefTarget } from "@/lib/ai/schemas";
import type { AttentionItem } from "@/lib/sales/attention";
import type { SalesReport } from "@/lib/sales/report";

const LIST_CAP = 10;
const ATTENTION_CAP = 25;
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
};

const HREF_PATTERNS: { pattern: RegExp; entityType: EntityType; key: (m: RegExpExecArray) => string; id: (m: RegExpExecArray) => string }[] = [
  { pattern: /^\/sales\/invoices\/([^/]+)$/, entityType: "invoice", key: (m) => `invoice:${m[1]}`, id: (m) => m[1]! },
  { pattern: /^\/sales\/quotes\/([^/]+)$/, entityType: "quote", key: (m) => `quote:${m[1]}`, id: (m) => m[1]! },
  { pattern: /^\/sales\/orders\/([^/]+)$/, entityType: "order", key: (m) => `order:${m[1]}`, id: (m) => m[1]! },
  { pattern: /^\/sales\/customers\/(contact|company)\/([^/]+)$/, entityType: "customer", key: (m) => `customer:${m[1]}:${m[2]}`, id: (m) => m[2]! },
  { pattern: /^\/requests\/([^/]+)$/, entityType: "opportunity", key: (m) => `opportunity-request:${m[1]}`, id: (m) => m[1]! },
];

export function buildDailySalesContext(s: ContextSources) {
  const refs = new Map<string, RefTarget>();
  const register = (key: string, target: RefTarget): string => {
    refs.set(key, target);
    return key;
  };

  const refFromHref = (href: string): string | null => {
    for (const { pattern, entityType, key, id } of HREF_PATTERNS) {
      const m = pattern.exec(href);
      if (m) return register(key(m), { entity_type: entityType, entity_id: id(m), url: href });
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

  const context: DailySalesContext = {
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
    recent_payments: {
      count: s.recentPayments.count,
      total: s.recentPayments.total,
      items: s.recentPayments.items.slice(0, LIST_CAP).map((p) => ({
        ...p,
        ref: register(`invoice:${p.invoice_id}`, {
          entity_type: "invoice",
          entity_id: p.invoice_id,
          url: `/sales/invoices/${p.invoice_id}`,
        }),
      })),
    },
    accepted_quotes: {
      count: s.acceptedQuotes.count,
      total: s.acceptedQuotes.total,
      items: s.acceptedQuotes.items.slice(0, LIST_CAP).map((q) => ({
        ...q,
        ref: register(`quote:${q.id}`, { entity_type: "quote", entity_id: q.id, url: `/sales/quotes/${q.id}` }),
      })),
    },
    stale_opportunities: s.staleOpportunities.slice(0, LIST_CAP).map((o) => ({
      ...o,
      ref: register(`opportunity:${o.id}`, {
        entity_type: "opportunity",
        entity_id: o.id,
        url: o.request_id ? `/requests/${o.request_id}` : "/opportunities",
      }),
    })),
    low_stock: s.lowStock.slice(0, LIST_CAP).map((p) => ({
      ...p,
      ref: register(`product:${p.id}`, { entity_type: "product", entity_id: p.id, url: `/sales/products/${p.id}` }),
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

  return { context, refs, metrics };
}
