import Decimal from "decimal.js";

export type LineInput = {
  quantity: string | number;
  unitPrice: string | number;
  discountPercent: string | number;
  taxRate: string | number;
};

const round2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Same formula as the SQL line trigger (spec 3.4), kept as Decimal for exact sums. */
function computeLineDecimal(l: LineInput) {
  const gross = new Decimal(l.quantity).times(l.unitPrice);
  const discount = round2(gross.times(l.discountPercent).div(100));
  const subtotal = round2(gross).minus(discount);
  const tax = round2(subtotal.times(l.taxRate).div(100));
  return { discount, subtotal, tax, total: subtotal.plus(tax), rate: new Decimal(l.taxRate) };
}

export function computeLine(l: LineInput) {
  const { discount, subtotal, tax, total } = computeLineDecimal(l);
  return {
    discount: discount.toFixed(2),
    subtotal: subtotal.toFixed(2),
    tax: tax.toFixed(2),
    total: total.toFixed(2),
  };
}

export function computeTotals(lines: LineInput[]) {
  let subtotal = new Decimal(0);
  let discountTotal = new Decimal(0);
  let taxTotal = new Decimal(0);
  const byRate = new Map<string, { rate: Decimal; base: Decimal; tax: Decimal }>();

  for (const line of lines) {
    const c = computeLineDecimal(line);
    subtotal = subtotal.plus(c.subtotal);
    discountTotal = discountTotal.plus(c.discount);
    taxTotal = taxTotal.plus(c.tax);
    const key = c.rate.toFixed(2);
    const entry = byRate.get(key) ?? { rate: c.rate, base: new Decimal(0), tax: new Decimal(0) };
    entry.base = entry.base.plus(c.subtotal);
    entry.tax = entry.tax.plus(c.tax);
    byRate.set(key, entry);
  }

  return {
    subtotal: subtotal.toFixed(2),
    discountTotal: discountTotal.toFixed(2),
    taxTotal: taxTotal.toFixed(2),
    total: subtotal.plus(taxTotal).toFixed(2),
    taxBreakdown: [...byRate.values()]
      .sort((a, b) => b.rate.comparedTo(a.rate))
      .map((e) => ({ rate: e.rate.toFixed(2), base: e.base.toFixed(2), tax: e.tax.toFixed(2) })),
  };
}

/** Quantity of an order line still to invoice. */
export function remainingQuantity(quantity: number, invoiced: number): number {
  return new Decimal(quantity).minus(invoiced).toNumber();
}

/** Value of the invoiced part of an order: each line pro rata, rounded to cents per line. */
export function invoicedAmount(lines: { quantity: number; quantity_invoiced: number; line_total: number }[]): string {
  return lines
    .reduce((sum, l) => sum.plus(round2(new Decimal(l.line_total).times(l.quantity_invoiced).div(l.quantity))), new Decimal(0))
    .toFixed(2);
}

/**
 * Parses a user-typed number in Spanish ("1.250,50", "1,5") or plain ("1250.50") format.
 * Spanish convention: with a comma, dots are thousands separators and the comma is the decimal mark.
 * Without a comma, dot-grouped digits ("1.250", "1.250.000") are thousands; any other dot is the decimal mark
 * ("1.25", "0.125"). Returns a normalised plain decimal string, or null when the input is not a number.
 */
export function parseDecimal(input: string): string | null {
  const raw = input.trim().replace(/\s/g, "");
  let normalised = raw;
  if (raw.includes(",")) normalised = raw.replace(/\./g, "").replace(",", ".");
  else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(raw)) normalised = raw.replace(/\./g, "");
  if (!/^-?\d+(\.\d+)?$/.test(normalised)) return null;
  return new Decimal(normalised).toFixed();
}

export function formatMoney(value: string | number | null | undefined, currency = "EUR"): string {
  const n = value === null || value === undefined || value === "" ? 0 : Number(value);
  return new Intl.NumberFormat("es-ES", { style: "currency", currency }).format(n);
}

/** A stored number ("12.5", 12.5) as the user types it in an input: Spanish decimal comma, no grouping. */
export function toInputDecimal(value: string | number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value).replace(".", ",");
}

export function formatQuantity(value: string | number | null | undefined): string {
  const n = value === null || value === undefined || value === "" ? 0 : Number(value);
  return new Intl.NumberFormat("es-ES", { maximumFractionDigits: 3 }).format(n);
}
