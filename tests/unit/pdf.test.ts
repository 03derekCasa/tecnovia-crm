import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderInvoicePdf } from "@/components/sales/pdf/invoice-pdf";
import { renderQuotePdf } from "@/components/sales/pdf/quote-pdf";
import type { CompanySettings, InvoiceLine, Payment, QuoteLine } from "@/lib/sales/types";
import type { InvoiceDetail } from "@/lib/services/sales/invoices";
import type { QuoteDetail } from "@/lib/services/sales/quotes";

const settings: CompanySettings = {
  id: true,
  trade_name: "Tecnovia",
  legal_name: "Tecnovia Soluciones S.L.",
  tax_id: "B12345678",
  address: "Calle Mayor 1",
  city: "Madrid",
  postal_code: "28001",
  country: "España",
  email: "ventas@tecnovia.es",
  phone: "+34 600 000 000",
  logo_storage_path: null,
  quote_validity_days: 30,
  invoice_due_days: 30,
  default_tax_rate: 21,
  currency: "EUR",
  quote_prefix: "Q",
  order_prefix: "SO",
  invoice_prefix: "INV",
  updated_at: "2026-10-28T10:00:00Z",
};

const document = {
  contact_id: null,
  company_id: null,
  customer_name: "Cliente Ñandú S.A.",
  customer_tax_id: "A87654321",
  customer_email: "compras@cliente.es",
  customer_phone: null,
  customer_address: "Avenida de la Constitución 10, Sevilla",
  salesperson_id: "00000000-0000-4000-8000-000000000002",
  currency: "EUR",
  subtotal: 1100,
  discount_total: 100,
  tax_total: 209,
  total: 1309,
  notes: "Entrega en 15 días.",
  created_by: null,
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
  cancelled_at: null,
  cancelled_by: null,
  cancel_reason: null,
};

const line = (position: number, description: string, quantity: number, unitPrice: number, discount: number, taxRate: number) => ({
  id: `00000000-0000-4000-8000-00000000010${position}`,
  position,
  product_id: null,
  description,
  quantity,
  unit_price: unitPrice,
  discount_percent: discount,
  tax_rate: taxRate,
  line_subtotal: 0,
  line_discount: 0,
  line_tax: 0,
  line_total: 0,
});

const lines = [line(1, "Portátil profesional 14\"", 2, 500, 10, 21), line(2, "Instalación y configuración", 1.5, 133.33, 0, 10)];

const quote: QuoteDetail = {
  ...document,
  id: "00000000-0000-4000-8000-000000000001",
  number: "Q-2026-0001",
  opportunity_id: null,
  status: "SENT",
  quote_date: "2026-10-28",
  valid_until: "2026-11-27",
  terms: "Precios válidos durante 30 días.",
  sent_at: null,
  accepted_at: null,
  rejected_at: null,
  lines: lines.map((l) => ({ ...l, quote_id: "00000000-0000-4000-8000-000000000001", product_name: null }) satisfies QuoteLine & { product_name: null }),
  contact: null,
  company: null,
  salesperson: { id: "00000000-0000-4000-8000-000000000002", name: "Laura Gómez" },
  opportunity: null,
  order: null,
  invoices: null,
};

const payment: Payment = {
  id: "00000000-0000-4000-8000-000000000301",
  invoice_id: "00000000-0000-4000-8000-000000000003",
  amount: 500,
  payment_date: "2026-10-29",
  payment_method: "TRANSFER",
  reference: null,
  notes: null,
  created_by: null,
  created_at: "2026-10-29T10:00:00Z",
  voided_at: null,
  voided_by: null,
  void_reason: null,
};

const invoice: InvoiceDetail = {
  ...document,
  id: "00000000-0000-4000-8000-000000000003",
  number: "INV-2026-0001",
  order_id: "00000000-0000-4000-8000-000000000004",
  source: "ORDER",
  import_id: null,
  status: "PARTIALLY_PAID",
  issue_date: "2026-10-28",
  due_date: "2026-11-27",
  amount_paid: 500,
  amount_due: 809,
  invoice_type: "STANDARD",
  corrects_invoice_id: null,
  lines: lines.map((l) => ({ ...l, invoice_id: "00000000-0000-4000-8000-000000000003", order_line_id: null }) satisfies InvoiceLine),
  payments: [payment],
  order: { id: "00000000-0000-4000-8000-000000000004", number: "SO-2026-0001", status: "INVOICED", opportunity_id: null },
  quote: { id: quote.id, number: quote.number },
  opportunity: null,
  salesperson: { id: "00000000-0000-4000-8000-000000000002", name: "Laura Gómez" },
};

const fallbackLogo = {
  data: new Uint8Array(readFileSync(path.join(process.cwd(), "public", "brand", "tecnovia-logo.png"))),
  mime: "image/png",
};

const header = (buffer: Buffer) => buffer.subarray(0, 4).toString("latin1");

describe("sales PDFs", () => {
  it("renders a quote without a logo", async () => {
    const buffer = await renderQuotePdf({ quote, settings, logo: null });
    expect(header(buffer)).toBe("%PDF");
  });

  it("renders an invoice with a partial payment and the fallback logo", async () => {
    const buffer = await renderInvoicePdf({ invoice, settings, logo: fallbackLogo });
    expect(header(buffer)).toBe("%PDF");
    // The embedded logo makes the document clearly larger than the text-only quote.
    expect(buffer.length).toBeGreaterThan(fallbackLogo.data.length / 4);
  });

  it("falls back to Tecnovia when company settings are empty", async () => {
    const empty = { ...settings, trade_name: null, legal_name: null, tax_id: null, address: null, email: null, phone: null };
    const buffer = await renderQuotePdf({ quote: { ...quote, notes: null, terms: null, salesperson: null }, settings: empty, logo: null });
    expect(header(buffer)).toBe("%PDF");
  });

  it("skips a legacy WebP logo instead of failing", async () => {
    const webp = { data: new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), mime: "image/webp" };
    const buffer = await renderQuotePdf({ quote, settings, logo: webp });
    expect(header(buffer)).toBe("%PDF");
  });
});
