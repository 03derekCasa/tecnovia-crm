export type QuoteStatus = "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "EXPIRED" | "CANCELLED";
export type SalesOrderStatus =
  | "DRAFT"
  | "CONFIRMED"
  | "PROCESSING"
  | "READY"
  | "DELIVERED"
  | "PARTIALLY_INVOICED"
  | "INVOICED"
  | "CANCELLED";
export type InvoiceStatus = "DRAFT" | "ISSUED" | "PARTIALLY_PAID" | "PAID" | "OVERDUE" | "CANCELLED";
export type PaymentMethod = "CASH" | "CARD" | "TRANSFER" | "OTHER";

// Numeric columns arrive from PostgREST as JSON numbers; timestamps and dates as ISO strings.

export type ProductCategory = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
};

export type Product = {
  id: string;
  name: string;
  description: string | null;
  sku: string | null;
  barcode: string | null;
  category_id: string | null;
  sale_price: number;
  /** Absent for sellers without the cost permission (they read `products_catalog`). */
  cost_price?: number | null;
  tax_rate: number;
  stock_quantity: number;
  minimum_stock: number;
  track_stock: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
};

export type CompanySettings = {
  id: boolean;
  trade_name: string | null;
  legal_name: string | null;
  tax_id: string | null;
  address: string | null;
  city: string | null;
  postal_code: string | null;
  country: string | null;
  email: string | null;
  phone: string | null;
  logo_storage_path: string | null;
  quote_validity_days: number;
  invoice_due_days: number;
  default_tax_rate: number;
  currency: string;
  quote_prefix: string;
  order_prefix: string;
  invoice_prefix: string;
  updated_at: string;
};

type DocumentBase = {
  id: string;
  number: string;
  contact_id: string | null;
  company_id: string | null;
  customer_name: string | null;
  customer_tax_id: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  customer_address: string | null;
  salesperson_id: string | null;
  currency: string;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  total: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
};

type LineBase = {
  id: string;
  position: number;
  product_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  tax_rate: number;
  line_subtotal: number;
  line_discount: number;
  line_tax: number;
  line_total: number;
};

export type Quote = DocumentBase & {
  opportunity_id: string | null;
  status: QuoteStatus;
  quote_date: string;
  valid_until: string;
  terms: string | null;
  sent_at: string | null;
  accepted_at: string | null;
  rejected_at: string | null;
};

export type QuoteLine = LineBase & { quote_id: string };

export type SalesOrder = DocumentBase & {
  quote_id: string;
  opportunity_id: string | null;
  status: SalesOrderStatus;
  order_date: string;
  delivered_at: string | null;
};

export type SalesOrderLine = LineBase & {
  order_id: string;
  quote_line_id: string | null;
  quantity_invoiced: number;
};

export type Invoice = DocumentBase & {
  /** Null for invoices imported from a PDF (`source` IMPORT). */
  order_id: string | null;
  source: "ORDER" | "IMPORT";
  import_id: string | null;
  status: InvoiceStatus;
  issue_date: string;
  due_date: string;
  amount_paid: number;
  amount_due: number;
  invoice_type: "STANDARD" | "CREDIT_NOTE" | "DOWN_PAYMENT";
  corrects_invoice_id: string | null;
};

export type InvoiceLine = LineBase & {
  invoice_id: string;
  order_line_id: string | null;
};

export type Payment = {
  id: string;
  invoice_id: string;
  amount: number;
  payment_date: string;
  payment_method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
};

export type InvoiceImportStatus = "PENDING" | "CONFIRMED" | "DISCARDED";

export type InvoiceImport = {
  id: string;
  status: InvoiceImportStatus;
  storage_path: string;
  original_name: string;
  size_bytes: number;
  /** The validated AI output as received (never edited); null until the extraction ran. */
  extraction: unknown;
  model: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  /** Extraction failure code (AUTH, UNAVAILABLE, ...), null on success. */
  error: string | null;
  invoice_id: string | null;
  created_by: string;
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
};

export type ActionResult<T = undefined> =
  | { ok: true; message: string; data?: T }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };
