import "server-only";
import Decimal from "decimal.js";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { buildDailySalesContext, type ContextSources } from "@/lib/ai/context";
import { toMoneyString } from "@/lib/sales/money";
import { madridDayStartUtc } from "@/lib/sales/pending";
import { addDaysToDate, isLowStock, madridToday } from "@/lib/sales/status";
import { getAttentionItems, getSalesReport, rows } from "@/lib/services/sales/reports";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const WINDOW_DAYS = 6;
const ATTENTION_LIMIT = 25;
const TOP_QUOTES = 5;
const TOP_PAYMENTS = 5;
const STALE_LIMIT = 10;
const LOW_STOCK_LIMIT = 10;
/** Rows read where a sum or a filter runs in code; the window or catalogue is small. */
const ROW_LIMIT = 1000;

type Result<T> = { data: T[] | null; error: { message: string } | null; count?: number | null };

const sum = (values: (number | string)[]) =>
  values.reduce<Decimal>((acc, v) => acc.plus(String(v)), new Decimal(0));

async function loadSalesToday(today: string): Promise<ContextSources["salesToday"]> {
  const r = await createServerSupabaseClient()
    .from("invoices")
    .select("total")
    .neq("status", "CANCELLED")
    .eq("issue_date", today)
    .limit(ROW_LIMIT);
  const invoices = rows(r as Result<{ total: number | string }>);
  return { count: invoices.length, total: sum(invoices.map((i) => i.total)).toFixed(2) };
}

async function loadRecentPayments(today: string): Promise<ContextSources["recentPayments"]> {
  const r = await createServerSupabaseClient()
    .from("payments")
    .select("invoice_id, amount, payment_date, invoices(number, customer_name)")
    .is("voided_at", null)
    .gte("payment_date", addDaysToDate(today, -WINDOW_DAYS))
    .order("amount", { ascending: false })
    .limit(ROW_LIMIT);
  const payments = rows(
    r as unknown as Result<{
      invoice_id: string;
      amount: number | string;
      payment_date: string;
      invoices: { number: string; customer_name: string | null } | null;
    }>,
  );
  return {
    count: payments.length,
    total: sum(payments.map((p) => p.amount)).toFixed(2),
    items: payments.slice(0, TOP_PAYMENTS).map((p) => ({
      invoice_id: p.invoice_id,
      invoice_number: p.invoices?.number ?? "",
      customer_name: p.invoices?.customer_name ?? null,
      amount: toMoneyString(p.amount),
      payment_date: p.payment_date,
    })),
  };
}

async function loadAcceptedQuotes(today: string): Promise<{ items: ContextSources["acceptedQuotes"]; count: number }> {
  const r = await createServerSupabaseClient()
    .from("sales_quotes")
    .select("id, number, customer_name, total, accepted_at", { count: "exact" })
    .gte("accepted_at", madridDayStartUtc(today, -WINDOW_DAYS))
    .order("total", { ascending: false })
    .limit(TOP_QUOTES);
  const quotes = rows(r as Result<{ id: string; number: string; customer_name: string | null; total: number | string; accepted_at: string }>);
  return { items: quotes.map((q) => ({ ...q, total: toMoneyString(q.total) })), count: r.count ?? quotes.length };
}

async function loadStaleOpportunities(today: string): Promise<{ items: ContextSources["staleOpportunities"]; count: number }> {
  const r = await createServerSupabaseClient()
    .from("opportunities")
    .select("id, title, stage, value, request_id, updated_at", { count: "exact" })
    .not("stage", "in", "(WON,LOST)")
    .lt("updated_at", madridDayStartUtc(today, -WINDOW_DAYS))
    .order("updated_at")
    .limit(STALE_LIMIT);
  const opportunities = rows(
    r as Result<{ id: string; title: string; stage: string; value: number | string; request_id: string | null; updated_at: string }>,
  );
  return {
    items: opportunities.map(({ updated_at, value, ...o }) => ({
      ...o,
      value: toMoneyString(value),
      days_idle: differenceInCalendarDays(parseISO(today), parseISO(madridToday(new Date(updated_at)))),
    })),
    count: r.count ?? opportunities.length,
  };
}

async function loadLowStock(): Promise<ContextSources["lowStock"]> {
  const r = await createServerSupabaseClient()
    .from("products")
    .select("id, name, sku, stock_quantity, minimum_stock, track_stock")
    .eq("active", true)
    .eq("track_stock", true)
    .order("name")
    .limit(ROW_LIMIT);
  return rows(
    r as Result<{ id: string; name: string; sku: string | null; stock_quantity: number | string; minimum_stock: number | string; track_stock: boolean }>,
  )
    .filter((p) =>
      isLowStock({ track_stock: p.track_stock, stock_quantity: Number(p.stock_quantity), minimum_stock: Number(p.minimum_stock) }),
    )
    .slice(0, LOW_STOCK_LIMIT)
    .map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      stock_quantity: String(p.stock_quantity),
      minimum_stock: String(p.minimum_stock),
    }));
}

export async function loadDailySalesContext(): Promise<ReturnType<typeof buildDailySalesContext>> {
  const today = madridToday();
  const [report, attention, salesToday, recentPayments, acceptedQuotes, staleOpportunities, lowStock] = await Promise.all([
    getSalesReport(),
    getAttentionItems(ATTENTION_LIMIT),
    loadSalesToday(today),
    loadRecentPayments(today),
    loadAcceptedQuotes(today),
    loadStaleOpportunities(today),
    loadLowStock(),
  ]);
  return buildDailySalesContext({
    today,
    report,
    attention,
    salesToday,
    recentPayments,
    acceptedQuotes: acceptedQuotes.items,
    acceptedQuotesCount: acceptedQuotes.count,
    staleOpportunities: staleOpportunities.items,
    staleOpportunitiesCount: staleOpportunities.count,
    lowStock,
  });
}
