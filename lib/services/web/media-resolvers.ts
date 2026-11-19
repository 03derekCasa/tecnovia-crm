import "server-only";
import { dbErrorMessage } from "@/lib/sales/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import type { MediaRef, WebDocument } from "@/lib/web/document";
import { documentUploadRefs } from "@/lib/web/media/document-images";
import { demoMediaResolver, type MediaResolver, type ResolvedImage } from "@/lib/web/media/resolver";
import { MEDIA_BUCKET, PUBLIC_BUCKET, variantPath } from "@/lib/web/media/storage-paths";
import {
  faviconWidths,
  publicWidths,
  RATIO_VALUES,
  SOCIAL_WIDTH,
  variantRatio,
  type ImageRatio,
} from "@/lib/web/media/variants";
import { mediaStorage, SIGNED_URL_SECONDS, storageData, type MediaVariants } from "./media";

// Media resolvers of the server-rendered landing: signed URLs of web-media for the draft and the preview, public
// URLs of web-public for the published page.

// The service role reads the rows: the preview visitor has no session. Same cap as the preview lookup (public.ts).
const DB_TIMEOUT_MS = 5000;

type UploadRef = Extract<MediaRef, { source: "upload" }>;

/** srcSet over the widths (ascending); src is the 1280 width or the largest below it. */
function responsive(ratio: ImageRatio, widths: number[], url: (w: number) => string) {
  const src = widths.filter((w) => w <= 1280).at(-1) ?? widths[0]!;
  const largest = widths.at(-1)!;
  return {
    src: url(src),
    srcSet: widths.map((w) => `${url(w)} ${w}w`).join(", "),
    width: largest,
    height: Math.round(largest / RATIO_VALUES[ratio]),
  } satisfies ResolvedImage;
}

/**
 * Resolver for the draft and preview routes: one signing call for every width of every uploaded variant the
 * document references, valid for an hour. References to unknown media or variants resolve to null.
 */
export async function createDraftMediaResolver(pageId: string, document: WebDocument): Promise<MediaResolver> {
  const refs = documentUploadRefs(document);
  const urls = new Map<string, string>();
  const widthsOf = new Map<string, number[]>();
  if (refs.length > 0) {
    const { data, error } = await createAdminClient()
      .from("web_media")
      .select("id, variants")
      .eq("page_id", pageId)
      .in("id", [...new Set(refs.map((ref) => ref.id))])
      .abortSignal(AbortSignal.timeout(DB_TIMEOUT_MS));
    if (error) throw new Error(dbErrorMessage(error));
    const variants = new Map(((data ?? []) as { id: string; variants: MediaVariants }[]).map((r) => [r.id, r.variants]));
    const paths = new Set<string>();
    for (const ref of refs) {
      const widths = variants.get(ref.id)?.[ref.variant];
      if (!widths?.length) continue;
      widthsOf.set(`${ref.id}/${ref.variant}`, widths);
      for (const width of widths) paths.add(variantPath(pageId, ref.id, ref.variant, width));
    }
    if (paths.size > 0) {
      const signed = storageData(
        await mediaStorage().from(MEDIA_BUCKET).createSignedUrls([...paths], SIGNED_URL_SECONDS),
      );
      for (const s of signed) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
    }
  }
  return (ref, slot) => {
    if (ref?.source !== "upload") return demoMediaResolver(ref, slot);
    const widths = widthsOf.get(`${ref.id}/${ref.variant}`);
    const ratio = variantRatio(ref.variant);
    if (!widths || !ratio) return null;
    const url = (w: number) => urls.get(variantPath(pageId, ref.id, ref.variant, w));
    if (widths.some((w) => !url(w))) return null;
    return responsive(ratio, widths, (w) => url(w)!);
  };
}

/** Builds public URLs of published variant widths (string building only, no request). */
function publicVariantUrls(pageId: string) {
  const bucket = createPublicClient().storage.from(PUBLIC_BUCKET);
  return (ref: UploadRef, width: number) =>
    bucket.getPublicUrl(variantPath(pageId, ref.id, ref.variant, width)).data.publicUrl;
}

/** Resolver for the published page: publishing put every public width in web-public, so no read is needed. */
export function publicMediaResolver(pageId: string): MediaResolver {
  const url = publicVariantUrls(pageId);
  return (ref, slot) => {
    if (ref?.source !== "upload") return demoMediaResolver(ref, slot);
    const ratio = variantRatio(ref.variant);
    return ratio && responsive(ratio, publicWidths(ratio), (w) => url(ref, w));
  };
}

/** Open Graph image (the 1200 px wide 1.91x1 width) and favicons (192 and 512 squares) of a published page, when set. */
export function publicMetaImages(
  pageId: string,
  meta: WebDocument["meta"],
): {
  ogImage: { url: string; width: number; height: number } | null;
  icons: { url: string; sizes: string; type: string }[];
} {
  const url = publicVariantUrls(pageId);
  const og = meta.ogImage.media;
  const icon = meta.favicon.media;
  return {
    ogImage:
      og?.source === "upload" && variantRatio(og.variant) === "1.91x1"
        ? { url: url(og, SOCIAL_WIDTH), width: SOCIAL_WIDTH, height: Math.round(SOCIAL_WIDTH / RATIO_VALUES["1.91x1"]) }
        : null,
    icons:
      icon?.source === "upload" && variantRatio(icon.variant) === "1x1"
        ? faviconWidths().map((w) => ({ url: url(icon, w), sizes: `${w}x${w}`, type: "image/webp" }))
        : [],
  };
}
