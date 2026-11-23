import "server-only";
import sharp, { type Metadata, type SharpOptions } from "sharp";
import { FORMAT_MESSAGE, MAX_BYTES, SIZE_MESSAGE } from "./upload-rules";
import { defaultCrop, RATIO_VALUES, type Crop, type ImageRatio } from "./variants";

/** Error whose message can be shown to the user as is. */
export class MediaError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "MediaError";
  }
}

const DIMENSION_MESSAGE = "La imagen es demasiado grande (máximo 8000 px por lado).";

const MAX_SIDE = 8000;
const MAX_PIXELS = 40_000_000;
const SOURCE_MAX_SIDE = 2560;
const THUMBNAIL_WIDTH = 320;
const ACCEPTED_FORMATS = ["jpeg", "png", "webp"] as const;
type AcceptedFormat = (typeof ACCEPTED_FORMATS)[number];

// Untrusted input: refuse decompression bombs and abort on corrupt pixel data (minor warnings are tolerated,
// as camera JPEGs often carry them).
const INPUT_OPTIONS: SharpOptions = { limitInputPixels: MAX_PIXELS, failOn: "error" };

/** Decides the real type from the bytes (never the name or MIME) and checks size limits. */
export async function inspectImage(
  bytes: Buffer,
): Promise<{ format: AcceptedFormat; width: number; height: number }> {
  if (bytes.length > MAX_BYTES) throw new MediaError(SIZE_MESSAGE);
  let metadata: Metadata;
  try {
    // Header only (no pixel decode): lift the pixel limit here so oversize images get the dimension message.
    metadata = await sharp(bytes, { ...INPUT_OPTIONS, limitInputPixels: false }).metadata();
  } catch (error) {
    throw new MediaError(FORMAT_MESSAGE, { cause: error });
  }
  const format = metadata.format as string;
  if (!ACCEPTED_FORMATS.includes(format as AcceptedFormat)) throw new MediaError(FORMAT_MESSAGE);
  const { width, height } = metadata.autoOrient;
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new MediaError(DIMENSION_MESSAGE);
  }
  return { format: format as AcceptedFormat, width, height };
}

/** Validates, turns upright, strips metadata and stores at most 2560 px on the long side as WebP. */
export async function normaliseSource(bytes: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  await inspectImage(bytes);
  try {
    const { data, info } = await sharp(bytes, { ...INPUT_OPTIONS, autoOrient: true })
      .resize({ width: SOURCE_MAX_SIDE, height: SOURCE_MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch (error) {
    throw new MediaError(FORMAT_MESSAGE, { cause: error });
  }
}

/** Library thumbnail of a normalised source: 320 px wide (never enlarged), whole image, WebP. */
export async function renderThumbnail(source: Buffer): Promise<Buffer> {
  return sharp(source, INPUT_OPTIONS)
    .resize({ width: THUMBNAIL_WIDTH, withoutEnlargement: true })
    .webp({ quality: 75 })
    .toBuffer();
}

/** Crops a normalised source (null = centred default crop) and renders it at `width` x `width / ratio`, as WebP or,
 * for the Open Graph image, as JPEG. Metadata is never kept (sharp strips it unless asked to keep it). */
export async function renderVariant(
  source: Buffer,
  ratio: ImageRatio,
  crop: Crop | null,
  width: number,
  format: "webp" | "jpeg" = "webp",
): Promise<Buffer> {
  const image = sharp(source, INPUT_OPTIONS);
  const { width: sourceWidth, height: sourceHeight } = await image.metadata();
  const area = crop ?? defaultCrop(ratio, sourceWidth, sourceHeight);
  const left = clamp(Math.round(area.x * sourceWidth), 0, sourceWidth - 1);
  const top = clamp(Math.round(area.y * sourceHeight), 0, sourceHeight - 1);
  const framed = image
    .extract({
      left,
      top,
      width: clamp(Math.round(area.width * sourceWidth), 1, sourceWidth - left),
      height: clamp(Math.round(area.height * sourceHeight), 1, sourceHeight - top),
    })
    // "cover" absorbs pixel rounding so the output always has the exact slot size.
    .resize({ width, height: Math.round(width / RATIO_VALUES[ratio]), fit: "cover" });
  return (format === "jpeg" ? framed.jpeg({ quality: 85 }) : framed.webp({ quality: 80 })).toBuffer();
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}
