import "server-only";
import type { AiConfig } from "@/lib/ai/config";
import { AUTH_MESSAGE, RUN_BUDGET_MS } from "@/lib/ai/daily-sales-agent";
import {
  EMPTY_EXTRACTION,
  extractInvoice,
  invoiceExtractionSchema,
  reviewIssues,
  type InvoiceExtraction,
} from "@/lib/ai/invoice-extraction";
import { callModelWithDocument } from "@/lib/ai/services/llm";
import { dbErrorMessage } from "@/lib/sales/errors";
import {
  EXTRACTION_FAILED_MESSAGE,
  IMPORT_PDF_SIZE_MESSAGE,
  IMPORT_PDF_TYPE_MESSAGE,
  MAX_IMPORT_PDF_BYTES,
  normaliseTaxId,
} from "@/lib/sales/invoice-import";
import { isUuid } from "@/lib/sales/params";
import { requireSalesPermission } from "@/lib/sales/permissions";
import type { InvoiceImport } from "@/lib/sales/types";
import { orIlike } from "@/lib/services/sales/search";
import { personName } from "@/lib/services/sales/related";
import { getCompanySettings } from "@/lib/services/sales/settings";
import { removeQuietly, storageResult, timedStorage } from "@/lib/services/storage";
import type { InvoiceImportInput } from "@/lib/validations/sales";
import { createServerSupabaseClient } from "@/lib/supabase/server";

// Imports: rows through the session client (RLS: own or admin, can_manage_invoices; writes only through the definer
// RPCs of migration 0023), the PDF through the service role, as the bucket has no storage policies.

const BUCKET = "invoice-imports";
/** Project rule: every production query has a time limit. */
const DB_TIMEOUT_MS = 5000;
const SIGNED_URL_SECONDS = 3600;
const STORAGE_MESSAGE = "No se pudo acceder al PDF de la factura.";
const NOT_FOUND_MESSAGE = "Importación no encontrada.";
const NOT_PENDING_MESSAGE = "Esta importación ya no está pendiente.";
const MAX_MATCHES = 5;
/** Sent to the model instead of the user's file name, which is untrusted text. */
const MODEL_FILE_NAME = "invoice.pdf";

const IMPORT_COLUMNS =
  "id, status, storage_path, original_name, size_bytes, extraction, model, input_tokens, output_tokens, error, invoice_id, created_by, created_at, decided_by, decided_at";

export type CustomerMatches = {
  companies: { id: string; name: string; tax_id: string | null }[];
  contacts: { id: string; label: string }[];
};

export type InvoiceImportReview = {
  import: InvoiceImport;
  /** The stored extraction, or an empty one when the model failed or never ran. */
  extraction: InvoiceExtraction;
  /** Signed URL of the original PDF; "" when it could not be signed. */
  pdfUrl: string;
  companyCurrency: string;
  defaultDueDays: number;
  defaultTaxRate: number;
  customerMatches: CustomerMatches;
};

export type ExtractionOutcome = { ok: true; extraction: InvoiceExtraction } | { ok: false; message: string };

type Supabase = Awaited<ReturnType<typeof createServerSupabaseClient>>;

const dbSignal = () => AbortSignal.timeout(DB_TIMEOUT_MS);
const bucket = () => timedStorage().from(BUCKET);

/** Spanish message for an extraction failure code (`invoice_imports.error`). */
export function extractionFailureMessage(code: string): string {
  return code === "AUTH" ? AUTH_MESSAGE : EXTRACTION_FAILED_MESSAGE;
}

async function readImport(supabase: Supabase, importId: string): Promise<InvoiceImport | null> {
  const { data, error } = await supabase
    .from("invoice_imports")
    .select(IMPORT_COLUMNS)
    .eq("id", importId)
    .abortSignal(dbSignal())
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return (data as InvoiceImport | null) ?? null;
}

async function readPendingImport(supabase: Supabase, importId: string): Promise<InvoiceImport> {
  const row = isUuid(importId) ? await readImport(supabase, importId) : null;
  if (!row) throw new Error(NOT_FOUND_MESSAGE);
  if (row.status !== "PENDING") throw new Error(NOT_PENDING_MESSAGE);
  return row;
}

/** The stored extraction through the schema (it fills missing fields); empty when absent or unreadable. */
function storedExtraction(raw: unknown): InvoiceExtraction {
  const parsed = invoiceExtractionSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : structuredClone(EMPTY_EXTRACTION);
}

/** Creates a PENDING import and the signed URL the browser uploads the PDF to; stale imports' files are deleted. */
export async function startInvoiceImport(fileName: string, size: number): Promise<{ importId: string; path: string; token: string }> {
  await requireSalesPermission("canManageInvoices");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .rpc("start_invoice_import", { p_original_name: fileName, p_size_bytes: size })
    .abortSignal(dbSignal())
    .single();
  if (error) throw new Error(dbErrorMessage(error));
  const { import_id: importId, storage_path: path, stale_paths: stale } = data as {
    import_id: string;
    storage_path: string;
    stale_paths: string[] | null;
  };
  if (stale && stale.length > 0) await removeQuietly(bucket(), stale);
  const upload = storageResult(await bucket().createSignedUploadUrl(path), STORAGE_MESSAGE);
  return { importId, path, token: upload.token };
}

/**
 * Reads the uploaded PDF with the model and stores the result on the import (the empty extraction plus the error
 * code when the model failed). An upload that is not a PDF discards the import.
 */
export async function extractInvoiceImport(importId: string, config: AiConfig): Promise<ExtractionOutcome> {
  // The budget starts here so reading, downloading, the model calls and recording fit in the route's maxDuration.
  const deadline = Date.now() + RUN_BUDGET_MS;
  await requireSalesPermission("canManageInvoices");
  const supabase = await createServerSupabaseClient();
  const row = await readPendingImport(supabase, importId);

  const blob = storageResult(await bucket().download(row.storage_path), STORAGE_MESSAGE);
  if (blob.size > MAX_IMPORT_PDF_BYTES) {
    await discardInvoiceImport(importId);
    throw new Error(IMPORT_PDF_SIZE_MESSAGE);
  }
  const document = new Uint8Array(await blob.arrayBuffer());
  if (new TextDecoder().decode(document.subarray(0, 5)) !== "%PDF-") {
    await discardInvoiceImport(importId);
    throw new Error(IMPORT_PDF_TYPE_MESSAGE);
  }

  const result = await extractInvoice({ config, callModel: callModelWithDocument, document, fileName: MODEL_FILE_NAME, deadline });
  const { error } = await supabase
    .rpc("record_invoice_import_extraction", {
      p_import_id: importId,
      p_extraction: result.ok ? result.extraction : EMPTY_EXTRACTION,
      p_model: result.model,
      p_input_tokens: result.inputTokens,
      p_output_tokens: result.outputTokens,
      p_error: result.ok ? null : result.error,
    })
    .abortSignal(dbSignal());
  if (error) throw new Error(dbErrorMessage(error));
  return result.ok ? { ok: true, extraction: result.extraction } : { ok: false, message: extractionFailureMessage(result.error) };
}

/** Name words worth searching (3+ characters, at most 4). */
const nameWords = (name: string) =>
  [...new Set(name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3))].slice(0, 4);

/** The rows whose label contains the most of the words, best first. */
function rankByWords<T>(rows: T[], label: (row: T) => string, words: string[]): T[] {
  const score = (row: T) => words.filter((w) => label(row).toLowerCase().includes(w)).length;
  return rows
    .map((row) => ({ row, score: score(row) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_MATCHES)
    .map(({ row }) => row);
}

/**
 * Existing customers for the extracted one: companies with the same tax id; when none, companies and contacts whose
 * name shares words with the extracted name (contacts have no tax id).
 */
async function findCustomerMatches(supabase: Supabase, customer: InvoiceExtraction["customer"]): Promise<CustomerMatches> {
  const taxId = normaliseTaxId(customer.taxId);
  if (taxId) {
    // Any separators between the characters; the exact comparison runs on the normalised values.
    const pattern = `%${[...taxId].map((c) => c.replace(/[\\%_]/g, "\\$&")).join("%")}%`;
    const { data, error } = await supabase
      .from("companies")
      .select("id, name, tax_id")
      .ilike("tax_id", pattern)
      .limit(20)
      .abortSignal(dbSignal());
    if (error) throw new Error(dbErrorMessage(error));
    const companies = ((data ?? []) as CustomerMatches["companies"]).filter((c) => normaliseTaxId(c.tax_id) === taxId);
    if (companies.length > 0) return { companies: companies.slice(0, MAX_MATCHES), contacts: [] };
  }

  const words = nameWords(customer.name ?? "");
  if (words.length === 0) return { companies: [], contacts: [] };
  const [companiesRes, contactsRes] = await Promise.all([
    supabase
      .from("companies")
      .select("id, name, tax_id")
      .or(words.map((w) => orIlike(["name"], w)).join(","))
      .order("name")
      .limit(20)
      .abortSignal(dbSignal()),
    supabase
      .from("contacts")
      .select("id, first_name, last_name, email")
      .or(words.map((w) => orIlike(["first_name", "last_name"], w)).join(","))
      .order("first_name")
      .limit(20)
      .abortSignal(dbSignal()),
  ]);
  if (companiesRes.error) throw new Error(dbErrorMessage(companiesRes.error));
  if (contactsRes.error) throw new Error(dbErrorMessage(contactsRes.error));
  const companies = (companiesRes.data ?? []) as CustomerMatches["companies"];
  const contacts = ((contactsRes.data ?? []) as { id: string; first_name: string | null; last_name: string | null; email: string | null }[]).map(
    (c) => ({ id: c.id, label: personName(c) }),
  );
  return { companies: rankByWords(companies, (c) => c.name, words), contacts: rankByWords(contacts, (c) => c.label, words) };
}

async function signPdf(path: string): Promise<string | null> {
  const { data, error } = await bucket().createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error || !data) {
    console.error("invoice import pdf signing failed", path, error);
    return null;
  }
  return data.signedUrl;
}

/** Everything the review page needs; null when the import does not exist or RLS hides it. */
export async function getInvoiceImport(importId: string): Promise<InvoiceImportReview | null> {
  await requireSalesPermission("canManageInvoices");
  if (!isUuid(importId)) return null;
  const supabase = await createServerSupabaseClient();
  const [row, settings] = await Promise.all([readImport(supabase, importId), getCompanySettings()]);
  if (!row) return null;
  const extraction = storedExtraction(row.extraction);
  const [pdfUrl, customerMatches] = await Promise.all([signPdf(row.storage_path), findCustomerMatches(supabase, extraction.customer)]);
  return {
    import: row,
    extraction,
    pdfUrl: pdfUrl ?? "",
    companyCurrency: settings.currency,
    defaultDueDays: settings.invoice_due_days,
    defaultTaxRate: settings.default_tax_rate,
    customerMatches,
  };
}

/**
 * Creates the reviewed invoice. Withholding and a foreign currency are re-checked on the stored extraction (not on
 * what the client sends); the RPC checks the rest. A repeated confirm returns the same invoice id.
 */
export async function confirmInvoiceImport(input: InvoiceImportInput): Promise<string> {
  await requireSalesPermission("canManageInvoices");
  const supabase = await createServerSupabaseClient();
  const [row, settings] = await Promise.all([readImport(supabase, input.importId), getCompanySettings()]);
  if (!row) throw new Error(NOT_FOUND_MESSAGE);
  const { blocking } = reviewIssues(storedExtraction(row.extraction), settings.currency);
  if (blocking.length > 0) throw new Error(blocking[0]);

  const nullable = (value: string) => value || null;
  const { data, error } = await supabase
    .rpc("confirm_invoice_import", {
      p_import_id: input.importId,
      p_invoice: {
        number: input.number,
        issue_date: input.issueDate,
        due_date: input.dueDate,
        contact_id: nullable(input.contactId),
        company_id: nullable(input.companyId),
        customer_name: nullable(input.customerName),
        customer_tax_id: nullable(input.customerTaxId),
        customer_email: nullable(input.customerEmail),
        customer_phone: nullable(input.customerPhone),
        customer_address: nullable(input.customerAddress),
        // Omitted means the importing user; the RPC only lets an admin pick someone else.
        ...(input.salespersonId ? { salesperson_id: input.salespersonId } : {}),
        notes: nullable(input.notes),
      },
      // Amounts stay decimal strings so no float reaches SQL.
      p_lines: input.lines.map((l) => ({
        description: l.description,
        quantity: l.quantity,
        unit_price: l.unitPrice,
        discount_percent: l.discountPercent,
        tax_rate: l.taxRate,
      })),
      p_payment: input.alreadyPaid ? { payment_date: input.paymentDate, method: input.paymentMethod } : null,
    })
    .abortSignal(dbSignal());
  if (error) throw new Error(dbErrorMessage(error));
  return data as string;
}

/** Marks a PENDING import as discarded and deletes its PDF (best effort). */
export async function discardInvoiceImport(importId: string): Promise<void> {
  await requireSalesPermission("canManageInvoices");
  if (!isUuid(importId)) throw new Error(NOT_FOUND_MESSAGE);
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("discard_invoice_import", { p_import_id: importId }).abortSignal(dbSignal());
  if (error) throw new Error(dbErrorMessage(error));
  if (data) await removeQuietly(bucket(), [data as string]);
}

/** Signed URL of the original PDF of an imported invoice the user can read; null otherwise. */
export async function getImportPdfUrl(importId: string): Promise<string | null> {
  await requireSalesPermission("canManageInvoices");
  if (!isUuid(importId)) return null;
  // Through the invoice (invoice RLS), not the import row: every invoice manager reads the invoice, while the import
  // row is visible only to its creator and admins.
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("invoices")
    .select("id")
    .eq("import_id", importId)
    .abortSignal(dbSignal())
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return data ? signPdf(`${importId}/source.pdf`) : null;
}
