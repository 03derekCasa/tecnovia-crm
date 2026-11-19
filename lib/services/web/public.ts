import "server-only";
import { cache } from "react";
import { dbErrorMessage } from "@/lib/sales/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { webDocumentSchema, type WebDocument } from "@/lib/web/document";
import type { PaletteKey } from "@/lib/web/palettes";
import { slugSchema } from "@/lib/web/slug";
import type { TemplateKey } from "@/lib/web/templates";

export type PreviewWebPage = {
  /** Id of the page: names the folder of its images in storage. */
  pageId: string;
  slug: string;
  template: TemplateKey;
  palette: PaletteKey;
  document: WebDocument;
  /** Trade name, or "" when not configured. */
  companyName: string;
  /** Browser and Open Graph title: the SEO title, else the page's public name. */
  title: string;
};

export type PublishedWebPage = PreviewWebPage & { publishedAt: string };

// create_web_page_preview_token (migration 0018) issues 64 lowercase hex characters.
const PREVIEW_TOKEN_RE = /^[0-9a-f]{64}$/;

// public_name is required (3-80 chars, migration 0016), so the title is never empty.
const pageTitle = (document: WebDocument, publicName: string) => document.meta.seoTitle || publicName;

function parseDocument(raw: unknown, context: string): WebDocument | null {
  const parsed = webDocumentSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  console.error(`Invalid web document (${context})`, parsed.error.issues);
  return null;
}

/**
 * Published snapshot of a page, read through the anon client (RLS: only published pages and their published
 * revision). Null when the slug is not published, the revision is missing or its document is invalid.
 * Cached per request so generateMetadata and the page share one read.
 */
export const getPublishedPage = cache(async (slug: string): Promise<PublishedWebPage | null> => {
  if (!slugSchema.safeParse(slug).success) return null;
  const supabase = createPublicClient();
  const { data: page, error } = await supabase
    .from("web_pages")
    .select("slug, public_name, published_revision_id")
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (!page?.published_revision_id) return null;

  const { data: revision, error: revisionError } = await supabase
    .from("web_page_revisions")
    .select("page_id, document, template, palette, company_name, created_at")
    .eq("id", page.published_revision_id)
    .maybeSingle();
  if (revisionError) throw new Error(dbErrorMessage(revisionError));
  if (!revision) return null;

  const document = parseDocument(revision.document, `published ${slug}`);
  if (!document) return null;
  const companyName = (revision.company_name as string | null) ?? "";
  return {
    pageId: revision.page_id as string,
    slug,
    template: revision.template as TemplateKey,
    palette: revision.palette as PaletteKey,
    document,
    companyName,
    title: pageTitle(document, page.public_name as string),
    publishedAt: revision.created_at as string,
  };
});

/**
 * Current draft of the page holding this preview token, any status but archived. Uses the service-role client:
 * the token is the only credential, so the visitor needs no session. Null for unknown tokens.
 */
export const getPreviewPage = cache(async (token: string): Promise<PreviewWebPage | null> => {
  if (!PREVIEW_TOKEN_RE.test(token)) return null;
  const supabase = createAdminClient();
  const { data: page, error } = await supabase
    .from("web_pages")
    .select("id, slug, public_name, template, palette, draft_document")
    .eq("preview_token", token)
    .neq("status", "archived")
    // The service role has no statement_timeout of its own: cap the lookup client-side.
    .abortSignal(AbortSignal.timeout(5000))
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (!page) return null;

  const document = parseDocument(page.draft_document, `preview ${page.slug}`);
  if (!document) return null;
  const { data: settings, error: settingsError } = await supabase
    .from("company_settings")
    .select("trade_name")
    .eq("id", true)
    .abortSignal(AbortSignal.timeout(5000))
    .maybeSingle();
  if (settingsError) throw new Error(dbErrorMessage(settingsError));
  const companyName = (settings?.trade_name as string | null | undefined)?.trim() ?? "";
  return {
    pageId: page.id as string,
    slug: page.slug as string,
    template: page.template as TemplateKey,
    palette: page.palette as PaletteKey,
    document,
    companyName,
    title: pageTitle(document, page.public_name as string),
  };
});

/** Published slugs with the date of their published revision, for the sitemap. */
export async function listPublishedSlugs(): Promise<{ slug: string; publishedAt: string }[]> {
  const supabase = createPublicClient();
  const { data: pages, error } = await supabase
    .from("web_pages")
    .select("slug, published_revision_id")
    .eq("status", "published")
    .order("slug");
  if (error) throw new Error(dbErrorMessage(error));
  const published = ((pages ?? []) as { slug: string; published_revision_id: string | null }[]).filter(
    (p) => p.published_revision_id,
  );
  if (published.length === 0) return [];

  // anon cannot read web_pages.id, so the revision cannot be embedded through the page FK: read it separately.
  const { data: revisions, error: revisionError } = await supabase
    .from("web_page_revisions")
    .select("id, created_at")
    .in(
      "id",
      published.map((p) => p.published_revision_id),
    );
  if (revisionError) throw new Error(dbErrorMessage(revisionError));
  const dates = new Map(((revisions ?? []) as { id: string; created_at: string }[]).map((r) => [r.id, r.created_at]));
  return published.flatMap((p) => {
    const publishedAt = dates.get(p.published_revision_id!);
    return publishedAt ? [{ slug: p.slug, publishedAt }] : [];
  });
}
