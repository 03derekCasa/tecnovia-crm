// Storage locations of landing images, built only on the server from validated ids (never from client paths).

/** Private bucket: uploaded originals, normalised sources and draft variants. */
export const MEDIA_BUCKET = "web-media";
/** Public bucket: the variants of published pages, at the same paths as in MEDIA_BUCKET. */
export const PUBLIC_BUCKET = "web-public";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ORIGINAL_RE = new RegExp(`^(${UUID})/originals/${UUID}$`, "i");

/** Where the browser uploads an original before it is checked and normalised. */
export const originalPath = (pageId: string, uploadId: string) => `${pageId}/originals/${uploadId}`;

/** Only exactly `<pageId>/originals/<uuid>` of this page. */
export function isOriginalPath(pageId: string, path: string): boolean {
  return ORIGINAL_RE.exec(path)?.[1] === pageId;
}

export const mediaFolder = (pageId: string, mediaId: string) => `${pageId}/${mediaId}`;

export const sourcePath = (pageId: string, mediaId: string) => `${mediaFolder(pageId, mediaId)}/source.webp`;

export const thumbnailPath = (pageId: string, mediaId: string) => `${mediaFolder(pageId, mediaId)}/thumb.webp`;

export const variantFileName = (variant: string, width: number) => `${variant}-${width}.webp`;

export const variantPath = (pageId: string, mediaId: string, variant: string, width: number) =>
  `${mediaFolder(pageId, mediaId)}/${variantFileName(variant, width)}`;
