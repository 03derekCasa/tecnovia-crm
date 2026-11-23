// Pure helpers shared by the editor, the document schema and the server image pipeline (no sharp here).

export type ImageRatio = "4x3" | "16x9" | "1x1" | "4x5" | "1.91x1";

/** Width divided by height for each slot ratio. */
export const RATIO_VALUES: Record<ImageRatio, number> = {
  "4x3": 4 / 3,
  "16x9": 16 / 9,
  "1x1": 1,
  "4x5": 4 / 5,
  "1.91x1": 1.91,
};

/** Crop rectangle as fractions (0..1) of the source width and height. */
export type Crop = { x: number; y: number; width: number; height: number };

const BASE_WIDTHS = [640, 1280, 1920];
/** Width of the Open Graph image, always rendered for 1.91x1 variants. */
export const SOCIAL_WIDTH = 1200;
const FAVICON_WIDTHS = [192, 512];

// cyrb53: a small, fast, well-distributed synchronous string hash, so the key stays isomorphic.
function cyrb53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

const round4 = (value: number) => Math.round(value * 10000) / 10000;

/** Content-addressed key `<ratio>-<cropHash>`, unique per media item; a null crop means the centred default crop. */
export function variantKey(ratio: ImageRatio, crop: Crop | null): string {
  const rounded = crop && [crop.x, crop.y, crop.width, crop.height].map(round4);
  return `${ratio}-${cyrb53(JSON.stringify(rounded))}`;
}

/** Matches what variantKey produces: a known ratio and the 14 hex digits of the crop hash. */
export const VARIANT_KEY_RE = new RegExp(
  `^(${Object.keys(RATIO_VALUES).map((ratio) => ratio.replace(".", "\\.")).join("|")})-[0-9a-f]{14}$`,
);

/** Largest centred rectangle with the ratio inside a source of the given size. */
export function defaultCrop(ratio: ImageRatio, sourceWidth: number, sourceHeight: number): Crop {
  const target = RATIO_VALUES[ratio];
  if (sourceWidth / sourceHeight > target) {
    const width = (sourceHeight * target) / sourceWidth;
    return { x: (1 - width) / 2, y: 0, width, height: 1 };
  }
  const height = sourceWidth / target / sourceHeight;
  return { x: 0, y: (1 - height) / 2, width: 1, height };
}

/** Widths to render for a slot: never wider than the crop in source pixels, at least one. */
export function variantWidths(
  ratio: ImageRatio,
  sourceWidth: number,
  sourceHeight: number,
  crop: Crop | null,
): number[] {
  const cropWidth = Math.round((crop ?? defaultCrop(ratio, sourceWidth, sourceHeight)).width * sourceWidth);
  const fitting = BASE_WIDTHS.filter((width) => width <= cropWidth);
  const widths = fitting.length > 0 ? fitting : [Math.max(1, cropWidth)];
  // The social image always gets the 1200 px width Open Graph expects, even if that means enlarging.
  if (ratio === "1.91x1" && !widths.includes(SOCIAL_WIDTH)) widths.push(SOCIAL_WIDTH);
  return widths.sort((a, b) => a - b);
}

/** Square sizes rendered for the favicon. */
export function faviconWidths(): number[] {
  return [...FAVICON_WIDTHS];
}

/** Ratio encoded in a variant key, or null for a malformed key. */
export function variantRatio(key: string): ImageRatio | null {
  const ratio = key.slice(0, key.indexOf("-"));
  return Object.hasOwn(RATIO_VALUES, ratio) ? (ratio as ImageRatio) : null;
}

/** Widths rendered for a variant: the slot widths, plus the favicon squares for square variants (any square image
 * can be the favicon). */
export function renderedWidths(
  ratio: ImageRatio,
  sourceWidth: number,
  sourceHeight: number,
  crop: Crop | null,
): number[] {
  const widths = variantWidths(ratio, sourceWidth, sourceHeight, crop);
  const extra = ratio === "1x1" ? FAVICON_WIDTHS.filter((width) => !widths.includes(width)) : [];
  return [...widths, ...extra].sort((a, b) => a - b);
}

/** Narrowest crop accepted, in source pixels. */
export const MIN_CROP_WIDTH = 320;

/** True when the crop is narrower than MIN_CROP_WIDTH or than the smallest width the slot would render. */
export function isCropTooSmall(ratio: ImageRatio, sourceWidth: number, sourceHeight: number, crop: Crop): boolean {
  const cropWidth = crop.width * sourceWidth;
  return cropWidth < Math.max(MIN_CROP_WIDTH, Math.min(...variantWidths(ratio, sourceWidth, sourceHeight, crop)));
}

/** Rectangle in percentages (0..100) of the image, as react-easy-crop reports and accepts it. */
export type PercentArea = { x: number; y: number; width: number; height: number };

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** A react-easy-crop area as a crop in fractions, kept inside the image (the library may overshoot by a rounding). */
export function cropFromPercentages(area: PercentArea): Crop {
  const x = clamp01(area.x / 100);
  const y = clamp01(area.y / 100);
  return { x, y, width: Math.min(clamp01(area.width / 100), 1 - x), height: Math.min(clamp01(area.height / 100), 1 - y) };
}

/** A stored crop as the area react-easy-crop opens with. */
export function cropToPercentages(crop: Crop): PercentArea {
  return { x: crop.x * 100, y: crop.y * 100, width: crop.width * 100, height: crop.height * 100 };
}
