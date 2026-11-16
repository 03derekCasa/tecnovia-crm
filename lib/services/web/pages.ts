import "server-only";
import { dbErrorMessage } from "@/lib/sales/errors";
import { isUuid } from "@/lib/sales/params";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { CreateWebPageData } from "@/lib/validations/web";
import { demoDocument } from "@/lib/web/demo-content";
import type { PaletteKey } from "@/lib/web/palettes";
import { requireWebPermission } from "@/lib/web/permissions";
import type { WebPageStatus } from "@/lib/web/status";
import type { TemplateKey } from "@/lib/web/templates";

/** Raised by create_web_page (migration 0016) when the slug is taken. */
export const SLUG_TAKEN_MESSAGE = "Ya existe una landing con ese slug";

export type WebPageRow = {
  id: string;
  internal_name: string;
  public_name: string;
  slug: string;
  template: TemplateKey;
  palette: PaletteKey;
  status: WebPageStatus;
  updated_at: string;
};

export type WebPageDetail = WebPageRow & {
  objective: string | null;
  campaign: string | null;
  created_at: string;
  /** Unvalidated JSON; parse it with webDocumentSchema before rendering. */
  draft_document: unknown;
};

const ROW_COLUMNS = "id, internal_name, public_name, slug, template, palette, status, updated_at";

/** Pages that are not archived, newest first. */
export async function listWebPages(): Promise<WebPageRow[]> {
  await requireWebPermission();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("web_pages")
    .select(ROW_COLUMNS)
    .neq("status", "archived")
    .order("created_at", { ascending: false });
  if (error) throw new Error(dbErrorMessage(error));
  return (data ?? []) as WebPageRow[];
}

export async function getWebPage(id: string): Promise<WebPageDetail | null> {
  await requireWebPermission();
  if (!isUuid(id)) return null;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("web_pages")
    .select(`${ROW_COLUMNS}, objective, campaign, created_at, draft_document`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return data as WebPageDetail | null;
}

/** Creates the page with the template's demo content as its first draft; returns its id. */
export async function createWebPage(input: CreateWebPageData): Promise<string> {
  await requireWebPermission();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("create_web_page", {
    p_internal_name: input.internalName,
    p_public_name: input.publicName,
    p_objective: input.objective,
    p_campaign: input.campaign,
    p_slug: input.slug,
    p_template: input.template,
    p_palette: input.palette,
    p_document: demoDocument(input.template, input.publicName),
  });
  if (error) throw new Error(dbErrorMessage(error));
  return data as string;
}

/**
 * Company trade name shown in the wizard and passed to the landing. company_settings is readable only by sellers
 * (RLS, migration 0008), so web-only users get an empty name.
 */
export async function getCompanyName(): Promise<string> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("company_settings").select("trade_name").eq("id", true).maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return data?.trade_name ?? "";
}
