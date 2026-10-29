import "server-only";
import { requireAdmin } from "@/lib/auth";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import { LOGO_EXTENSIONS, validateLogoFile } from "@/lib/sales/logo";
import type { CompanySettings } from "@/lib/sales/types";
import type { CompanySettingsInput } from "@/lib/validations/sales";
import { createServerSupabaseClient } from "@/lib/supabase/server";
// The only sanctioned createAdminClient() use in the sales module: the private `branding`
// bucket has no storage.objects policies, so the logo is uploaded, read and signed server-side,
// always after an explicit permission check (requireAdmin to write, requireSalesPermission to read).
import { createAdminClient } from "@/lib/supabase/admin";

const BUCKET = "branding";
// webp stays mapped for logos uploaded before uploads were limited to PNG/JPG (the PDFs then use the fallback logo).
const EXTENSION_MIMES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

export async function getCompanySettings(): Promise<CompanySettings> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("company_settings").select("*").eq("id", true).single();
  if (error) throw new Error(dbErrorMessage(error));
  return data as CompanySettings;
}

export async function updateCompanySettings(input: CompanySettingsInput): Promise<CompanySettings> {
  await requireAdmin();
  const nullable = (value: string) => value || null;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("company_settings")
    .update({
      trade_name: input.tradeName,
      legal_name: nullable(input.legalName),
      tax_id: nullable(input.taxId),
      address: nullable(input.address),
      city: nullable(input.city),
      postal_code: nullable(input.postalCode),
      country: nullable(input.country),
      email: nullable(input.email),
      phone: nullable(input.phone),
      quote_validity_days: input.quoteValidityDays,
      invoice_due_days: input.invoiceDueDays,
      default_tax_rate: input.defaultTaxRate,
      quote_prefix: input.quotePrefix,
      order_prefix: input.orderPrefix,
      invoice_prefix: input.invoicePrefix,
    })
    .eq("id", true)
    .select("*")
    .single();
  if (error) throw new Error(dbErrorMessage(error));
  return data as CompanySettings;
}

/** Stores a new logo (png/jpg, max 1 MB) and returns its storage path. */
export async function uploadCompanyLogo(file: File): Promise<string> {
  await requireAdmin();
  const invalid = validateLogoFile(file);
  if (invalid) throw new Error(invalid);
  if (file.size === 0) throw new Error("Selecciona una imagen.");
  const extension = LOGO_EXTENSIONS[file.type];

  const { logo_storage_path: previousPath } = await getCompanySettings();
  const admin = createAdminClient();
  const path = `logo/${Date.now()}.${extension}`;
  const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, file, { contentType: file.type });
  if (uploadError) throw new Error("No se pudo subir el logo: " + uploadError.message);

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.from("company_settings").update({ logo_storage_path: path }).eq("id", true);
  if (error) {
    await admin.storage.from(BUCKET).remove([path]);
    throw new Error(dbErrorMessage(error));
  }
  if (previousPath) {
    // The new logo is already in use; a leftover old file is only logged.
    const { error: removeError } = await admin.storage.from(BUCKET).remove([previousPath]);
    if (removeError) console.error("Could not remove the previous company logo", { path: previousPath, message: removeError.message });
  }
  return path;
}

/** Logo bytes for PDF rendering, or null when no logo is configured. */
export async function getCompanyLogoBytes(): Promise<{ data: Uint8Array; mime: string } | null> {
  await requireSalesPermission();
  const { logo_storage_path: path } = await getCompanySettings();
  if (!path) return null;
  const { data, error } = await createAdminClient().storage.from(BUCKET).download(path);
  if (error || !data) {
    console.error("Could not download the company logo", { path, message: error?.message });
    return null;
  }
  const mime = EXTENSION_MIMES[path.split(".").pop() ?? ""] ?? data.type;
  return { data: new Uint8Array(await data.arrayBuffer()), mime };
}

/** Signed URL (1 hour) to display the logo, or null when none is configured. */
export async function getCompanyLogoUrl(): Promise<string | null> {
  await requireSalesPermission();
  const { logo_storage_path: path } = await getCompanySettings();
  if (!path) return null;
  const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error) {
    console.error("Could not sign the company logo URL", { path, message: error.message });
    return null;
  }
  return data.signedUrl;
}
