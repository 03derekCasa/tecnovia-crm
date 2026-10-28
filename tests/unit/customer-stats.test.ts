import { describe, expect, it } from "vitest";
import { computeCustomerStats } from "@/lib/sales/customer-stats";

const today = "2026-10-28";
const invoices = [
  { status: "ISSUED" as const, total: 0.1, amount_due: 0.1, issue_date: "2026-10-01" },
  { status: "PARTIALLY_PAID" as const, total: 0.2, amount_due: 0.05, issue_date: "2026-10-20" },
  { status: "PAID" as const, total: 100, amount_due: 0, issue_date: "2026-09-01" },
  { status: "CANCELLED" as const, total: 999, amount_due: 999, issue_date: "2026-10-27" },
];
const orders = [
  { status: "CONFIRMED" as const, total: 50, order_date: "2026-08-01" },
  { status: "INVOICED" as const, total: 25.5, order_date: "2026-09-15" },
  { status: "CANCELLED" as const, total: 1000, order_date: "2026-10-26" },
];

describe("computeCustomerStats", () => {
  it("measures invoice managers on non-cancelled invoices with exact decimals", () => {
    const s = computeCustomerStats({ quotes: [], orders, invoices }, today);
    expect(s).toMatchObject({
      basis: "invoices",
      totalSold: "100.30",
      pendingCollection: "0.15",
      lastPurchase: "2026-10-20",
      averageTicket: "33.43",
    });
  });

  it("measures other users on non-cancelled orders and hides the pending amount", () => {
    const s = computeCustomerStats({ quotes: [], orders, invoices: null }, today);
    expect(s).toMatchObject({
      basis: "orders",
      totalSold: "75.50",
      pendingCollection: null,
      lastPurchase: "2026-09-15",
      averageTicket: "37.75",
    });
  });

  it("returns zeros and no last purchase without documents", () => {
    const s = computeCustomerStats({ quotes: [], orders: [], invoices: [] }, today);
    expect(s).toMatchObject({ totalSold: "0.00", pendingCollection: "0.00", lastPurchase: null, averageTicket: "0.00" });
  });

  it("counts drafts and unexpired sent quotes as open", () => {
    const quotes = [
      { status: "DRAFT" as const, valid_until: "2026-01-01" },
      { status: "SENT" as const, valid_until: "2026-10-28" },
      { status: "SENT" as const, valid_until: "2026-10-27" },
      { status: "ACCEPTED" as const, valid_until: "2026-12-01" },
    ];
    expect(computeCustomerStats({ quotes, orders: [], invoices: null }, today).openQuotes).toBe(2);
  });
});
