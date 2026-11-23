import "server-only";
import { dbErrorMessage } from "@/lib/sales/errors";
import { processPublicRequest } from "@/lib/services/leadIntake";
import { createAdminClient } from "@/lib/supabase/admin";
import { describeError } from "@/lib/utils/safeError";
import type { WebFormInput } from "@/lib/validations/webForm";
import { webDocumentSchema } from "@/lib/web/document";
import type { PaletteKey } from "@/lib/web/palettes";
import { slugSchema } from "@/lib/web/slug";
import type { TemplateKey } from "@/lib/web/templates";

export type WebFormTarget = {
  pageId: string;
  revisionId: string;
  publicName: string;
  template: TemplateKey;
  palette: PaletteKey;
  campaign: string | null;
};

// requests.subject max length.
const SUBJECT_MAX = 200;

/**
 * Published page that accepts landing form submissions: its published snapshot must hold a visible form section.
 * Service-role read (the anon client cannot read web_pages.id or campaign). Template and palette come from the
 * revision, i.e. what the visitor saw. Null when anything is missing.
 */
export async function getWebFormTarget(slug: string): Promise<WebFormTarget | null> {
  if (!slugSchema.safeParse(slug).success) return null;
  const supabase = createAdminClient();
  const { data: page, error } = await supabase
    .from("web_pages")
    .select("id, public_name, status, published_revision_id, campaign")
    .eq("slug", slug)
    .eq("status", "published")
    .abortSignal(AbortSignal.timeout(5000))
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (!page?.published_revision_id) return null;

  const { data: revision, error: revisionError } = await supabase
    .from("web_page_revisions")
    .select("document, template, palette")
    .eq("id", page.published_revision_id)
    .abortSignal(AbortSignal.timeout(5000))
    .maybeSingle();
  if (revisionError) throw new Error(dbErrorMessage(revisionError));
  if (!revision) return null;

  const document = webDocumentSchema.safeParse(revision.document);
  if (!document.success) {
    console.error(`Invalid web document (form ${slug})`, document.error.issues);
    return null;
  }
  if (!document.data.sections.some((s) => s.type === "form" && !s.hidden)) return null;

  return {
    pageId: page.id as string,
    revisionId: page.published_revision_id as string,
    publicName: page.public_name as string,
    template: revision.template as TemplateKey,
    palette: revision.palette as PaletteKey,
    campaign: (page.campaign as string | null) ?? null,
  };
}

/**
 * Files the submission in the lead intake and records which page, revision, template and palette produced it.
 * The record is analytics: if it fails the lead is already saved, so the error is logged and swallowed.
 */
export async function submitWebForm(target: WebFormTarget, input: WebFormInput): Promise<{ requestId: string }> {
  const { request } = await processPublicRequest(
    {
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      phone: input.phone,
      companyName: input.companyName,
      message: input.message,
      subject: `Landing: ${target.publicName}`.slice(0, SUBJECT_MAX),
    },
    { source: "landing", sourceRef: target.pageId },
  );
  const requestId = request.id as string;

  try {
    const { error } = await createAdminClient()
      .from("web_form_submissions")
      .insert({
        page_id: target.pageId,
        revision_id: target.revisionId,
        request_id: requestId,
        template: target.template,
        palette: target.palette,
        campaign: target.campaign,
      })
      .abortSignal(AbortSignal.timeout(5000));
    if (error) console.error("Could not record web form submission", describeError(error));
  } catch (err) {
    console.error("Could not record web form submission", describeError(err));
  }
  return { requestId };
}
