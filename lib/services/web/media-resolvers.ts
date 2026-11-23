import "server-only";
import { timedStorage } from "@/lib/services/storage";
import { createPublicClient } from "@/lib/supabase/public";
import type { MediaRef, WebDocument } from "@/lib/web/document";
import { documentUploadRefs } from "@/lib/web/media/document-images";
import { demoMediaResolver, type MediaResolver, type ResolvedImage } from "@/lib/web/media/resolver";
import { MEDIA_BUCKET, PUBLIC_BUCKET, socialImagePath, variantPath } from "@/lib/web/media/storage-paths";
import { faviconWidths, RATIO_VALUES, SOCIAL_WIDTH, variantRatio } from "@/lib/web/media/variants";
import { SIGNED_URL_SECONDS, storageData } from "./media";

// Media resolvers of the server-rendered landing: signed URLs of web-media for the draft and the preview, public
// URLs of web-public for the published page. Both list only the widths the reference carries, which exist.

type UploadRef = Extract<MediaRef, { source: "upload" }>;

/** srcSet over the reference's widths (ascending); src and the intrinsic size are the largest width. */
function responsive(ref: UploadRef, url: (width: number) => string | undefined): ResolvedImage | null {
  const ratio = variantRatio(ref.variant);
  const urls = ref.widths.map(url);
  if (!ratio || urls.some((u) => !u)) return null;
  const largest = ref.widths.at(-1)!;
  return {
    src: urls.at(-1)!,
    srcSet: ref.widths.map((w, i) => `${urls[i]} ${w}w`).join(", "),
    width: largest,
    height: Math.round(largest / RATIO_VALUES[ratio]),
  };
}

/**
 * Resolver for the draft and preview routes: one signing call (valid for an hour) for every width of every uploaded
 * image the document references. Paths are built under the page's folder, so only its own files can be signed;
 * a file that does not exist is not signed and its image resolves to null.
 */
export async function createDraftMediaResolver(pageId: string, document: WebDocument): Promise<MediaResolver> {
  const paths = new Set(
    documentUploadRefs(document).flatMap((ref) => ref.widths.map((w) => variantPath(pageId, ref.id, ref.variant, w))),
  );
  const urls = new Map<string, string>();
  if (paths.size > 0) {
    const signed = storageData(await timedStorage().from(MEDIA_BUCKET).createSignedUrls([...paths], SIGNED_URL_SECONDS));
    for (const s of signed) if (s.path && s.signedUrl && !s.error) urls.set(s.path, s.signedUrl);
  }
  return (ref, slot) =>
    ref?.source === "upload"
      ? responsive(ref, (w) => urls.get(variantPath(pageId, ref.id, ref.variant, w)))
      : demoMediaResolver(ref, slot);
}

/** Public URL of a published file (string building only, no request). */
const publicUrl = (path: string) => createPublicClient().storage.from(PUBLIC_BUCKET).getPublicUrl(path).data.publicUrl;

/** Builds public URLs of published variant widths. */
function publicVariantUrls(pageId: string) {
  return (ref: UploadRef, width: number) => publicUrl(variantPath(pageId, ref.id, ref.variant, width));
}

/** Resolver for the published page: publishing copied every width of each reference to web-public. */
export function publicMediaResolver(pageId: string): MediaResolver {
  const url = publicVariantUrls(pageId);
  return (ref, slot) =>
    ref?.source === "upload" ? responsive(ref, (w) => url(ref, w)) : demoMediaResolver(ref, slot);
}

/** Open Graph image (the JPEG of the 1200 px wide 1.91x1 width) and favicons (192 and 512 squares) of a published
 * page, when the references carry those widths. */
export function publicMetaImages(
  pageId: string,
  meta: WebDocument["meta"],
): {
  ogImage: { url: string; width: number; height: number; type: string } | null;
  icons: { url: string; sizes: string; type: string }[];
} {
  const url = publicVariantUrls(pageId);
  const og = meta.ogImage.media;
  const icon = meta.favicon.media;
  return {
    ogImage:
      og?.source === "upload" && variantRatio(og.variant) === "1.91x1" && og.widths.includes(SOCIAL_WIDTH)
        ? {
            url: publicUrl(socialImagePath(pageId, og.id, og.variant)),
            width: SOCIAL_WIDTH,
            height: Math.round(SOCIAL_WIDTH / RATIO_VALUES["1.91x1"]),
            type: "image/jpeg",
          }
        : null,
    icons:
      icon?.source === "upload" && variantRatio(icon.variant) === "1x1"
        ? faviconWidths()
            .filter((w) => icon.widths.includes(w))
            .map((w) => ({ url: url(icon, w), sizes: `${w}x${w}`, type: "image/webp" }))
        : [],
  };
}
