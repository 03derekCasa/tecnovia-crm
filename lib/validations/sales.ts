import Decimal from "decimal.js";
import { z } from "zod";
import { parseDecimal } from "@/lib/sales/money";

type DecimalOptions = { min?: number; max?: number; minExclusive?: boolean; maxDecimals: number };

/** Spanish/plain number text -> normalised decimal string, with range and precision checks. */
function decimal({ min, max, minExclusive = false, maxDecimals }: DecimalOptions) {
  return z.string().transform((value, ctx) => {
    const parsed = parseDecimal(value);
    const fail = (message: string) => {
      ctx.addIssue({ code: "custom", message });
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
const optionalUuid = z.uuid("Valor no válido").or(z.literal("")).optional().default("");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida");
const optionalDate = isoDate.or(z.literal("")).optional().default("");
const optionalEmail = z.string().trim().pipe(z.email("Email no válido").max(200)).or(z.literal("")).optional().default("");
const paymentMethod = z.enum(["CASH", "CARD", "TRANSFER", "OTHER"]);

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

const quoteLineSchema = z.object({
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
    requestId: z.uuid().optional(),
    contactId: optionalUuid,
    companyId: optionalUuid,
    opportunityId: optionalUuid,
    salespersonId: optionalUuid,
    customerName: optionalText(200),
    customerTaxId: optionalText(50),
    customerEmail: optionalEmail,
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
    error: "Selecciona un contacto o una empresa",
    path: ["contactId"],
  });

export const invoiceFromOrderSchema = z
  .object({
    orderId: z.uuid(),
    // Client idempotency key: a retried or double-clicked submit must not issue two invoices.
    requestId: z.uuid().optional(),
    // Every order line is sent so errors keep the form index; zero quantities leave the line out of the invoice.
    lines: z
      .array(z.object({ orderLineId: z.uuid(), quantity: stock }))
      .transform((lines) => lines.filter((l) => !new Decimal(l.quantity).isZero()))
      .refine((lines) => lines.length > 0, "Indica la cantidad a facturar de al menos una línea"),
    issueDate: isoDate,
    dueDate: isoDate,
    notes: optionalText(3000),
  })
  .refine((i) => i.dueDate >= i.issueDate, {
    error: "El vencimiento no puede ser anterior a la emisión",
    path: ["dueDate"],
  });

/** Review form of an invoice imported from a PDF; the RPC re-checks number, dates, salesperson and payment. */
export const invoiceImportSchema = z
  .object({
    importId: z.uuid(),
    number: z.string().trim().min(1, "Obligatorio").max(50),
    issueDate: isoDate,
    dueDate: isoDate,
    contactId: optionalUuid,
    companyId: optionalUuid,
    salespersonId: optionalUuid,
    customerName: optionalText(200),
    customerTaxId: optionalText(50),
    customerEmail: optionalEmail,
    customerPhone: optionalText(40),
    customerAddress: optionalText(300),
    // Imported lines are never linked to catalog products.
    lines: z.array(quoteLineSchema.omit({ productId: true })).min(1, "Añade al menos una línea"),
    notes: optionalText(3000),
    alreadyPaid: z.boolean().default(false),
    paymentDate: optionalDate,
    paymentMethod: paymentMethod.or(z.literal("")).optional().default(""),
  })
  .refine((i) => i.dueDate >= i.issueDate, {
    error: "El vencimiento no puede ser anterior a la emisión",
    path: ["dueDate"],
  })
  .refine((i) => i.contactId !== "" || i.companyId !== "" || i.customerName !== "", {
    error: "Indica el cliente",
    path: ["customerName"],
  })
  .refine((i) => !i.alreadyPaid || i.paymentDate !== "", { error: "Indica la fecha de cobro", path: ["paymentDate"] })
  .refine((i) => !i.alreadyPaid || i.paymentMethod !== "", { error: "Indica el método de cobro", path: ["paymentMethod"] });

export const paymentSchema = z.object({
  invoiceId: z.uuid(),
  requestId: z.uuid().optional(),
  amount: decimal({ min: 0, minExclusive: true, max: 9999999999.99, maxDecimals: 2 }),
  paymentDate: optionalDate,
  method: paymentMethod,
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
  email: optionalEmail,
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
export type InvoiceImportInput = z.infer<typeof invoiceImportSchema>;
/** What the import review form sends before parsing. */
export type InvoiceImportFormInput = z.input<typeof invoiceImportSchema>;
export type PaymentInput = z.infer<typeof paymentSchema>;
/** What the payment form sends before parsing. */
export type PaymentFormInput = z.input<typeof paymentSchema>;
export type CompanySettingsInput = z.infer<typeof companySettingsSchema>;
