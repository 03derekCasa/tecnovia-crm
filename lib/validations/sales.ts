import Decimal from "decimal.js";
import { z } from "zod";
import { parseDecimal } from "@/lib/sales/money";

type DecimalOptions = { min?: number; max?: number; minExclusive?: boolean; maxDecimals: number };

/** Spanish/plain number text -> normalised decimal string, with range and precision checks. */
function decimal({ min, max, minExclusive = false, maxDecimals }: DecimalOptions) {
  return z.string().transform((value, ctx) => {
    const parsed = parseDecimal(value);
    const fail = (message: string) => {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message });
      return z.NEVER;
    };
    if (parsed === null) return fail("Número no válido");
    const n = new Decimal(parsed);
    if (n.decimalPlaces() > maxDecimals) {
      return fail(maxDecimals === 0 ? "Debe ser un número entero" : `Máximo ${maxDecimals} decimales`);
    }
    if (min !== undefined && (minExclusive ? n.lte(min) : n.lt(min))) {
      return fail(minExclusive ? `Debe ser mayor que ${min}` : `Debe ser como mínimo ${min}`);
    }
    if (max !== undefined && n.gt(max)) return fail(`Debe ser como máximo ${max}`);
    return parsed;
  });
}

const money = decimal({ min: 0, max: 9999999999.99, maxDecimals: 2 });
const percent = decimal({ min: 0, max: 100, maxDecimals: 2 });
const quantity = decimal({ min: 0, max: 999999999.999, minExclusive: true, maxDecimals: 3 });
const stock = decimal({ min: 0, max: 999999999.999, maxDecimals: 3 });

const optionalText = (max: number) => z.string().trim().max(max).optional().default("");
const optionalUuid = z.string().uuid("Valor no válido").or(z.literal("")).optional().default("");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida");
const optionalDate = isoDate.or(z.literal("")).optional().default("");

export const categorySchema = z.object({
  name: z.string().trim().min(1, "Obligatorio").max(100),
  description: optionalText(1000),
});

export const productSchema = z.object({
  name: z.string().trim().min(1, "Obligatorio").max(200),
  description: optionalText(3000),
  sku: optionalText(80),
  barcode: optionalText(80),
  categoryId: optionalUuid,
  salePrice: money,
  // Empty means "no cost recorded".
  costPrice: z.union([z.literal("").transform(() => null), money]).optional().transform((v) => v ?? null),
  taxRate: percent,
  stockQuantity: stock.optional().default("0"),
  minimumStock: stock.optional().default("0"),
  trackStock: z.boolean().default(true),
  active: z.boolean().default(true),
});

export const quoteLineSchema = z.object({
  productId: optionalUuid,
  description: z.string().trim().min(1, "Obligatorio").max(500),
  quantity,
  unitPrice: money,
  discountPercent: percent,
  taxRate: percent,
});

export const quoteSchema = z
  .object({
    id: optionalUuid,
    // Client idempotency key: a retried or double-clicked submit must not create two quotes.
    requestId: z.string().uuid().optional(),
    contactId: optionalUuid,
    companyId: optionalUuid,
    opportunityId: optionalUuid,
    salespersonId: optionalUuid,
    customerName: optionalText(200),
    customerTaxId: optionalText(50),
    customerEmail: z.string().trim().email("Email no válido").max(200).or(z.literal("")).optional().default(""),
    customerPhone: optionalText(40),
    customerAddress: optionalText(300),
    quoteDate: optionalDate,
    validUntil: optionalDate,
    notes: optionalText(3000),
    terms: optionalText(3000),
    // Drafts may have no lines; sending or confirming requires at least one (enforced in SQL).
    lines: z.array(quoteLineSchema),
  })
  .refine((q) => q.contactId !== "" || q.companyId !== "", {
    message: "Selecciona un contacto o una empresa",
    path: ["contactId"],
  });

export const invoiceFromOrderSchema = z
  .object({
    orderId: z.string().uuid(),
    // Client idempotency key: a retried or double-clicked submit must not issue two invoices.
    requestId: z.string().uuid().optional(),
    // Every order line is sent so errors keep the form index; zero quantities leave the line out of the invoice.
    lines: z
      .array(z.object({ orderLineId: z.string().uuid(), quantity: stock }))
      .transform((lines) => lines.filter((l) => !new Decimal(l.quantity).isZero()))
      .refine((lines) => lines.length > 0, "Indica la cantidad a facturar de al menos una línea"),
    issueDate: isoDate,
    dueDate: isoDate,
    notes: optionalText(3000),
  })
  .refine((i) => i.dueDate >= i.issueDate, {
    message: "El vencimiento no puede ser anterior a la emisión",
    path: ["dueDate"],
  });

export const paymentSchema = z.object({
  invoiceId: z.string().uuid(),
  requestId: z.string().uuid().optional(),
  amount: decimal({ min: 0, minExclusive: true, max: 9999999999.99, maxDecimals: 2 }),
  paymentDate: optionalDate,
  method: z.enum(["CASH", "CARD", "TRANSFER", "OTHER"]),
  reference: optionalText(200),
  notes: optionalText(1000),
});

/** Reason required to void a payment or cancel an invoice. */
export const reasonSchema = z.string().trim().min(1, "Indica el motivo").max(500);

const prefix = z.string().trim().regex(/^[A-Z0-9]{1,6}$/, "1 a 6 caracteres: letras mayúsculas o números");

export const companySettingsSchema = z.object({
  tradeName: z.string().trim().min(1, "Obligatorio").max(200),
  legalName: optionalText(200),
  taxId: optionalText(50),
  address: optionalText(250),
  city: optionalText(120),
  postalCode: optionalText(20),
  country: optionalText(100),
  email: z.string().trim().email("Email no válido").max(200).or(z.literal("")).optional().default(""),
  phone: optionalText(40),
  // The table requires at least one day of validity.
  quoteValidityDays: z.coerce.number().int("Debe ser un número entero").min(1).max(365),
  invoiceDueDays: z.coerce.number().int("Debe ser un número entero").min(0).max(365),
  defaultTaxRate: percent,
  quotePrefix: prefix,
  orderPrefix: prefix,
  invoicePrefix: prefix,
});

export type CategoryInput = z.infer<typeof categorySchema>;
export type ProductInput = z.infer<typeof productSchema>;
export type QuoteLineInput = z.infer<typeof quoteLineSchema>;
export type QuoteInput = z.infer<typeof quoteSchema>;
/** What a client sends before parsing: optional fields may be omitted. */
export type QuoteFormInput = z.input<typeof quoteSchema>;
export type InvoiceFromOrderInput = z.infer<typeof invoiceFromOrderSchema>;
export type PaymentInput = z.infer<typeof paymentSchema>;
/** What the payment form sends before parsing. */
export type PaymentFormInput = z.input<typeof paymentSchema>;
export type CompanySettingsInput = z.infer<typeof companySettingsSchema>;
