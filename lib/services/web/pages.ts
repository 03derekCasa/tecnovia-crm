import "server-only";
import { dbErrorMessage } from "@/lib/sales/errors";
import { isUuid } from "@/lib/sales/params";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { CreateWebPageData, WebPageDesignData, WebPageSettingsData } from "@/lib/validations/web";
import { demoDocument } from "@/lib/web/demo-content";
import { webPageMetaSchema, type WebDocument } from "@/lib/web/document";
import type { RevisionKind } from "@/lib/web/history";
import type { PaletteKey } from "@/lib/web/palettes";
import { requireWebPermission } from "@/lib/web/permissions";
import type { WebPageStatus } from "@/lib/web/status";
import type { TemplateKey } from "@/lib/web/templates";

/** Raised by create_web_page (migration 0016) and update_web_page_settings (0018) when the slug is taken. */
export const SLUG_TAKEN_MESSAGE = "Ya existe una landing con ese slug";
/** Raised by update_web_page_settings (migration 0018) once the page has been published. */
export const SLUG_LOCKED_MESSAGE = "El slug no se puede cambiar después de publicar.";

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
  /** Sent back as the expected version by every draft write (optimistic concurrency). */
  draftVersion: number;
  /** Draft settings, or null when the stored meta does not pass webPageMetaSchema. */
  meta: WebDocument["meta"] | null;
  /** True once the page has been published at least once: the slug is then locked. */
  everPublished: boolean;
  /** Revisions the public page shows now and showed before the last publish (history markers, rollback). */
  publishedRevisionId: string | null;
  previousPublishedRevisionId: string | null;
  previewToken: string | null;
};

type WebPageDetailRow = Omit<
  WebPageDetail,
  "draftVersion" | "meta" | "everPublished" | "previewToken" | "publishedRevisionId" | "previousPublishedRevisionId"
> & {
  draft_version: number;
  preview_token: string | null;
  published_revision_id: string | null;
  previous_published_revision_id: string | null;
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
    .select(
      `${ROW_COLUMNS}, objective, campaign, created_at, draft_document, draft_version, preview_token, published_revision_id, previous_published_revision_id`,
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (!data) return null;
  const {
    draft_version,
    preview_token,
    published_revision_id,
    previous_published_revision_id,
    ...row
  } = data as WebPageDetailRow;
  const meta = webPageMetaSchema.safeParse((row.draft_document as { meta?: unknown } | null)?.meta);
  return {
    ...row,
    draftVersion: draft_version,
    meta: meta.success ? meta.data : null,
    // Publishing sets published_revision_id and nothing clears both pointers, so either one marks a past publish.
    everPublished: published_revision_id !== null || previous_published_revision_id !== null,
    publishedRevisionId: published_revision_id,
    previousPublishedRevisionId: previous_published_revision_id,
    previewToken: preview_token,
  };
}

/** Template of a page, or null when it does not exist (the editor save validates the draft against it). */
export async function getWebPageTemplate(id: string): Promise<TemplateKey | null> {
  await requireWebPermission();
  if (!isUuid(id)) return null;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("web_pages").select("template").eq("id", id).maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return (data?.template as TemplateKey | undefined) ?? null;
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

/** Saves the draft settings and slug (migration 0018); returns the new draft version. */
export async function updateWebPageSettings(
  id: string,
  expectedVersion: number,
  input: WebPageSettingsData,
): Promise<number> {
  await requireWebPermission();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("update_web_page_settings", {
    p_page_id: id,
    p_expected_version: expectedVersion,
    p_meta: input.meta,
    p_slug: input.slug,
  });
  if (error) throw new Error(dbErrorMessage(error));
  return data as number;
}

/** Replaces the draft document (migration 0019); returns the new draft version. */
export async function saveWebPageDraft(id: string, expectedVersion: number, document: WebDocument): Promise<number> {
  await requireWebPermission();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("save_web_page_draft", {
    p_page_id: id,
    p_expected_version: expectedVersion,
    p_document: document,
  });
  if (error) throw new Error(dbErrorMessage(error));
  return data as number;
}

/** Sets template, palette and the adapted draft in one write (migration 0019); returns the new draft version. */
export async function changeWebPageDesign(
  id: string,
  expectedVersion: number,
  input: WebPageDesignData & { document: WebDocument },
): Promise<number> {
  await requireWebPermission();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("change_web_page_design", {
    p_page_id: id,
    p_expected_version: expectedVersion,
    p_template: input.template,
    p_palette: input.palette,
    p_document: input.document,
  });
  if (error) throw new Error(dbErrorMessage(error));
  return data as number;
}

/** Creates (or rotates) the private preview token; the previous link stops working. */
export async function createWebPagePreviewToken(id: string): Promise<string> {
  await requireWebPermission();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("create_web_page_preview_token", { p_page_id: id });
  if (error) throw new Error(dbErrorMessage(error));
  return data as string;
}

/** Publishes the draft at expectedVersion as a new revision (admin only); returns the revision id. */
export async function publishWebPage(id: string, expectedVersion: number): Promise<string> {
  await requireWebPermission("canPublish");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("publish_web_page", { p_page_id: id, p_expected_version: expectedVersion });
  if (error) throw new Error(dbErrorMessage(error));
  return data as string;
}

/** Hides the public page (admin only). */
export async function unpublishWebPage(id: string): Promise<void> {
  await requireWebPermission("canPublish");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("unpublish_web_page", { p_page_id: id });
  if (error) throw new Error(dbErrorMessage(error));
}

/** Upper bound of every history query (spec 16: no query runs unbounded). */
const QUERY_TIMEOUT_MS = 5000;

export type WebPageRevision = {
  id: string;
  kind: RevisionKind;
  template: TemplateKey;
  palette: PaletteKey;
  createdAt: string;
  /** Null when the author's profile no longer exists. */
  authorName: string | null;
};

type WebPageRevisionRow = {
  id: string;
  kind: RevisionKind;
  template: TemplateKey;
  palette: PaletteKey;
  created_at: string;
  author_name: string | null;
};

/** Revisions of a page, newest first (migration 0022, at most 200). */
export async function listWebPageRevisions(pageId: string): Promise<WebPageRevision[]> {
  await requireWebPermission();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .rpc("list_web_page_revisions", { p_page_id: pageId })
    .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
  if (error) throw new Error(dbErrorMessage(error));
  return ((data ?? []) as WebPageRevisionRow[]).map((row) => ({
    id: row.id,
    kind: row.kind,
    template: row.template,
    palette: row.palette,
    createdAt: row.created_at,
    authorName: row.author_name,
  }));
}

/** One revision with its stored document (unvalidated JSON), read through RLS; null when missing or not visible.
 * companyName is the trade name snapshotted on publish (migration 0018); null for saved and restored revisions. */
export async function getWebPageRevision(revisionId: string): Promise<{
  id: string;
  pageId: string;
  document: unknown;
  template: TemplateKey;
  palette: PaletteKey;
  companyName: string | null;
} | null> {
  await requireWebPermission();
  if (!isUuid(revisionId)) return null;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("web_page_revisions")
    .select("id, page_id, document, template, palette, company_name")
    .eq("id", revisionId)
    .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS))
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (!data) return null;
  const { page_id, company_name, ...row } = data as {
    id: string;
    page_id: string;
    document: unknown;
    template: TemplateKey;
    palette: PaletteKey;
    company_name: string | null;
  };
  return { ...row, pageId: page_id, companyName: company_name };
}

/** Snapshots the draft at expectedVersion as a `saved` revision; returns its id. */
export async function saveWebPageRevision(id: string, expectedVersion: number): Promise<string> {
  await requireWebPermission();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .rpc("save_web_page_revision", { p_page_id: id, p_expected_version: expectedVersion })
    .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
  if (error) throw new Error(dbErrorMessage(error));
  return data as string;
}

/** Saves the current draft to the history and replaces it with the (normalized) revision document, template and
 * palette (admin only); returns the new draft version. */
export async function restoreWebPageRevision(
  id: string,
  revisionId: string,
  expectedVersion: number,
  document: WebDocument,
): Promise<number> {
  await requireWebPermission("canPublish");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .rpc("restore_web_page_revision", {
      p_page_id: id,
      p_revision_id: revisionId,
      p_expected_version: expectedVersion,
      p_document: document,
    })
    .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
  if (error) throw new Error(dbErrorMessage(error));
  return data as number;
}

/** Points the public page back at the previous published revision (admin only); returns that revision id. */
export async function rollbackWebPagePublish(id: string): Promise<string> {
  await requireWebPermission("canPublish");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .rpc("rollback_web_page_publish", { p_page_id: id })
    .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
  if (error) throw new Error(dbErrorMessage(error));
  return data as string;
}

/** Who changed the draft last and when; null when the page or its last editor is unknown. */
export async function getWebPageLastChange(id: string): Promise<{ authorName: string; updatedAt: string } | null> {
  await requireWebPermission();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .rpc("web_page_last_change", { p_page_id: id })
    .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS))
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  const row = data as { author_name: string | null; updated_at: string } | null;
  return row?.author_name ? { authorName: row.author_name, updatedAt: row.updated_at } : null;
}

/** Company trade name shown in the wizard and passed to the landing (readable by web editors, migration 0016). */
export async function getCompanyName(): Promise<string> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("company_settings").select("trade_name").eq("id", true).maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return data?.trade_name ?? "";
}
