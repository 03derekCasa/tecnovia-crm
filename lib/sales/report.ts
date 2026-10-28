import Decimal from "decimal.js";

/** Typed mirror of the `sales_report` RPC jsonb. Money is a 2-decimal string, counts are numbers. */
export type SalesReport = {
  kpis: {
    invoiced_this_month: string;
    open_quotes_count: number;
    open_quotes_value: string;
    orders_to_invoice_count: number;
    orders_to_invoice_value: string;
    receivable_count: number;
    receivable_value: string;
    overdue_count: number;
    overdue_value: string;
    average_ticket: string;
    /** 0-100 */
    conversion_rate: number;
    pipeline_value: string;
  };
  monthly: { month: string; invoiced: string }[];
  by_salesperson: { id: string | null; name: string; invoiced: string }[];
  by_customer: { contact_id: string | null; company_id: string | null; name: string; invoiced: string }[];
  top_products: { product_id: string | null; description: string; quantity: string; revenue: string }[];
  collected_vs_pending: { collected: string; pending: string };
};

type Raw = Record<string, any>;

// jsonb numerics may arrive as numbers or strings; Decimal keeps them exact.
const money = (v: unknown) => new Decimal(String(v ?? 0)).toFixed(2);
const count = (v: unknown) => Number(v ?? 0);
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v : []);

export function normalizeSalesReport(raw: Raw | null): SalesReport {
  const k: Raw = raw?.kpis ?? {};
  const cvp: Raw = raw?.collected_vs_pending ?? {};
  return {
    kpis: {
      invoiced_this_month: money(k.invoiced_this_month),
      open_quotes_count: count(k.open_quotes_count),
      open_quotes_value: money(k.open_quotes_value),
      orders_to_invoice_count: count(k.orders_to_invoice_count),
      orders_to_invoice_value: money(k.orders_to_invoice_value),
      receivable_count: count(k.receivable_count),
      receivable_value: money(k.receivable_value),
      overdue_count: count(k.overdue_count),
      overdue_value: money(k.overdue_value),
      average_ticket: money(k.average_ticket),
      conversion_rate: count(k.conversion_rate),
      pipeline_value: money(k.pipeline_value),
    },
    monthly: list(raw?.monthly).map((m) => ({ month: String(m.month), invoiced: money(m.invoiced) })),
    by_salesperson: list(raw?.by_salesperson).map((s) => ({ id: s.id ?? null, name: String(s.name), invoiced: money(s.invoiced) })),
    by_customer: list(raw?.by_customer).map((c) => ({
      contact_id: c.contact_id ?? null,
      company_id: c.company_id ?? null,
      name: String(c.name),
      invoiced: money(c.invoiced),
    })),
    top_products: list(raw?.top_products).map((p) => ({
      product_id: p.product_id ?? null,
      description: String(p.description),
      quantity: new Decimal(String(p.quantity ?? 0)).toFixed(),
      revenue: money(p.revenue),
    })),
    collected_vs_pending: { collected: money(cvp.collected), pending: money(cvp.pending) },
  };
}

/** True when there is nothing to report yet (no quotes, orders or invoices visible to the user). */
export function isReportEmpty(r: SalesReport, hasAttention: boolean): boolean {
  const { kpis } = r;
  return (
    !hasAttention &&
    kpis.open_quotes_count === 0 &&
    kpis.orders_to_invoice_count === 0 &&
    kpis.receivable_count === 0 &&
    kpis.conversion_rate === 0 &&
    new Decimal(kpis.invoiced_this_month).isZero() &&
    new Decimal(kpis.average_ticket).isZero() &&
    r.monthly.every((m) => new Decimal(m.invoiced).isZero()) &&
    r.by_customer.length === 0
  );
}
