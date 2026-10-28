import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { computeLine } from "@/lib/sales/money";
import { createTestDb, type TestDb } from "./harness";

// Deterministic mix of quantities, prices, discounts and rates, including half-cent rounding cases.
const quantities = ["1", "1.5", "3", "0.333", "12.345"];
const prices = ["10.00", "0.10", "19.99", "1234.56"];
const discounts = ["0", "10", "12.5", "33.33"];
const rates = ["0", "4", "10", "21"];

const combos = Array.from({ length: 20 }, (_, i) => ({
  quantity: quantities[i % quantities.length]!,
  unitPrice: prices[(i * 3) % prices.length]!,
  discountPercent: discounts[(i * 7) % discounts.length]!,
  taxRate: rates[(i * 5 + Math.floor(i / 4)) % rates.length]!,
}));

describe("money parity between computeLine and the SQL line trigger", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  });
  afterAll(async () => {
    await t.close();
  });

  it("covers 20 distinct combinations", () => {
    expect(new Set(combos.map((c) => JSON.stringify(c))).size).toBe(20);
  });

  it.each(combos.map((c, i) => [i, c] as const))("combination %i matches SQL", async (i, c) => {
    const { rows: quotes } = await t.db.query<{ id: string }>(
      `insert into public.sales_quotes (number, customer_name, valid_until)
       values ($1, 'Parity', current_date + 30) returning id`,
      [`Q-PARITY-${i}`],
    );
    const { rows } = await t.db.query<{
      line_discount: string;
      line_subtotal: string;
      line_tax: string;
      line_total: string;
    }>(
      `insert into public.sales_quote_lines (quote_id, description, quantity, unit_price, discount_percent, tax_rate)
       values ($1, 'Item', $2, $3, $4, $5) returning line_discount, line_subtotal, line_tax, line_total`,
      [quotes[0]!.id, c.quantity, c.unitPrice, c.discountPercent, c.taxRate],
    );
    const sql = rows[0]!;
    expect(computeLine(c)).toEqual({
      discount: sql.line_discount,
      subtotal: sql.line_subtotal,
      tax: sql.line_tax,
      total: sql.line_total,
    });
  });
});
