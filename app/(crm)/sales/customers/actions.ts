"use server";

import { z } from "zod";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import type { ActionResult } from "@/lib/sales/types";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { findOrCreateContact, isUniqueViolation, type ContactPort } from "@/lib/services/sales/customers-core";
import type { SearchResult } from "@/lib/services/sales/search";
import { normalizeCompanyName } from "@/lib/utils/normalize";

const quickCreateSchema = z
  .object({
    name: z.string().trim().min(1, "Obligatorio").max(200),
    email: z.string().trim().email("Email no válido").max(200).or(z.literal("")).optional().default(""),
    taxId: z.string().trim().max(50).optional().default(""),
    kind: z.enum(["contact", "company"]),
  })
  .refine((v) => v.kind !== "contact" || v.email !== "", { path: ["email"], message: "El email es obligatorio" });

type QuickCreateInput = z.input<typeof quickCreateSchema>;

const contactLabel = (c: { first_name: string; last_name: string | null }) =>
  [c.first_name, c.last_name].filter(Boolean).join(" ");

function contactPort(): ContactPort {
  const supabase = createServerSupabaseClient();
  const select = "id, first_name, last_name";
  return {
    async findByNormalizedEmail(email) {
      const { data, error } = await supabase.from("contacts").select(select).eq("normalized_email", email).maybeSingle();
      if (error) throw new Error(dbErrorMessage(error));
      return data ? { id: data.id, label: contactLabel(data) } : null;
    },
    async insert(row) {
      const { data, error } = await supabase.from("contacts").insert(row).select(select).single();
      // Keep the code so findOrCreateContact can recover from a unique-index race.
      if (error) throw Object.assign(new Error(dbErrorMessage(error)), { code: error.code });
      return { id: data.id, label: contactLabel(data) };
    },
  };
}

async function findOrCreateCompany(name: string, taxId: string): Promise<{ result: SearchResult; existed: boolean }> {
  const normalized = normalizeCompanyName(name);
  if (!normalized) throw new Error("Nombre de empresa no válido.");
  const supabase = createServerSupabaseClient();
  const select = "id, name, tax_id";
  const toResult = (c: { id: string; name: string; tax_id: string | null }): SearchResult => ({
    value: `company:${c.id}`,
    label: c.name,
    meta: c.tax_id ?? undefined,
    kind: "company",
  });

  const lookup = async () => {
    const { data, error } = await supabase.from("companies").select(select).eq("normalized_name", normalized).maybeSingle();
    if (error) throw new Error(dbErrorMessage(error));
    return data ? toResult(data) : null;
  };

  const existing = await lookup();
  if (existing) return { result: existing, existed: true };

  const { data, error } = await supabase
    .from("companies")
    .insert({ name, normalized_name: normalized, tax_id: taxId || null })
    .select(select)
    .single();
  if (error) {
    // A concurrent create won the unique index between the lookup and the insert.
    const winner = isUniqueViolation(error) ? await lookup() : null;
    if (winner) return { result: winner, existed: true };
    throw new Error(dbErrorMessage(error));
  }
  return { result: toResult(data), existed: false };
}

export async function quickCreateCustomerAction(input: QuickCreateInput): Promise<ActionResult<SearchResult>> {
  await requireSalesPermission();
  const parsed = quickCreateSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, message: "Revisa los campos marcados.", fieldErrors };
  }
  const { name, email, taxId, kind } = parsed.data;

  try {
    if (kind === "company") {
      const { result, existed } = await findOrCreateCompany(name, taxId);
      return {
        ok: true,
        message: existed ? "Ya existía una empresa con ese nombre; se ha seleccionado." : "Empresa creada",
        data: result,
      };
    }
    const { contact, existed } = await findOrCreateContact(contactPort(), { name, email });
    return {
      ok: true,
      message: existed ? "Ya existía un cliente con ese email; se ha seleccionado." : "Cliente creado",
      data: { value: `contact:${contact.id}`, label: contact.label, meta: email, kind: "contact" },
    };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "No se pudo crear el cliente." };
  }
}
