import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";

vi.mock("server-only", () => ({}));

import { inspectImage, MediaError, normaliseSource, renderVariant } from "@/lib/web/media/processing";
import {
  defaultCrop,
  faviconWidths,
  RATIO_VALUES,
  variantKey,
  variantWidths,
  type ImageRatio,
} from "@/lib/web/media/variants";

const FORMAT_MESSAGE = "Formato no admitido. Sube una imagen JPG, PNG o WebP.";
const DIMENSION_MESSAGE = "La imagen es demasiado grande (máximo 8000 px por lado).";
const SIZE_MESSAGE = "La imagen supera los 10 MB.";
const RATIOS = Object.keys(RATIO_VALUES) as ImageRatio[];

function blank(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } });
}

async function expectMediaError(promise: Promise<unknown>, message: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(MediaError);
  expect((error as Error).message).toBe(message);
  return error as MediaError;
}

describe("inspectImage", () => {
  it.each([
    ["jpeg", () => blank(300, 200).jpeg().toBuffer()],
    ["png", () => blank(300, 200).png().toBuffer()],
    ["webp", () => blank(300, 200).webp().toBuffer()],
  ] as const)("accepts %s with its dimensions", async (format, make) => {
    await expect(inspectImage(await make())).resolves.toEqual({ format, width: 300, height: 200 });
  });

  it("reports the upright dimensions of an EXIF-rotated JPEG", async () => {
    const bytes = await blank(300, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    await expect(inspectImage(bytes)).resolves.toEqual({ format: "jpeg", width: 200, height: 300 });
  });

  it("rejects an SVG", async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100"/></svg>',
    );
    await expectMediaError(inspectImage(svg), FORMAT_MESSAGE);
  });

  it("rejects an HTML page named .jpg", async () => {
    const html = Buffer.from("<!doctype html><html><body><script>alert(1)</script></body></html>");
    await expectMediaError(inspectImage(html), FORMAT_MESSAGE);
  });

  it("rejects random bytes and keeps the decoder error as cause", async () => {
    const random = Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 7919 + 13) % 256));
    const error = await expectMediaError(inspectImage(random), FORMAT_MESSAGE);
    expect(error.cause).toBeInstanceOf(Error);
  });

  it("rejects other image formats such as GIF", async () => {
    await expectMediaError(inspectImage(await blank(20, 20).gif().toBuffer()), FORMAT_MESSAGE);
  });

  it("rejects a side longer than 8000 px", async () => {
    await expectMediaError(inspectImage(await blank(9000, 10).png().toBuffer()), DIMENSION_MESSAGE);
  });

  it("rejects more than 40 megapixels", async () => {
    await expectMediaError(inspectImage(await blank(7000, 7000).png().toBuffer()), DIMENSION_MESSAGE);
  });

  it("rejects files over 10 MB before decoding", async () => {
    await expectMediaError(inspectImage(Buffer.alloc(10 * 1024 * 1024 + 1)), SIZE_MESSAGE);
  });
});

describe("normaliseSource", () => {
  it("shrinks a 6000x4000 JPEG to a 2560 px WebP without EXIF", async () => {
    const bytes = await blank(6000, 4000)
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: "Test" } } })
      .toBuffer();
    const result = await normaliseSource(bytes);
    expect(result.width).toBe(2560);
    expect(result.height).toBe(1707);
    const meta = await sharp(result.data).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(2560);
    expect(meta.height).toBe(1707);
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
  });

  it("does not enlarge small images", async () => {
    const result = await normaliseSource(await blank(400, 300).png().toBuffer());
    expect([result.width, result.height]).toEqual([400, 300]);
  });

  it("turns an EXIF-rotated JPEG upright", async () => {
    // Left half red, right half blue, stored landscape with orientation 6 (display rotated 90 degrees clockwise).
    const red = await sharp({ create: { width: 150, height: 200, channels: 3, background: "#ff0000" } })
      .png()
      .toBuffer();
    const bytes = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#0000ff" } })
      .composite([{ input: red, left: 0, top: 0 }])
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const result = await normaliseSource(bytes);
    expect([result.width, result.height]).toEqual([200, 300]);
    const { data, info } = await sharp(result.data).raw().toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number) => {
      const offset = (y * info.width + x) * info.channels;
      return [data[offset], data[offset + 1], data[offset + 2]];
    };
    // After a clockwise turn the stored left (red) half ends up on top.
    const top = pixel(100, 30);
    const bottom = pixel(100, 270);
    expect(top[0]).toBeGreaterThan(200);
    expect(top[2]).toBeLessThan(60);
    expect(bottom[2]).toBeGreaterThan(200);
    expect(bottom[0]).toBeLessThan(60);
    expect((await sharp(result.data).metadata()).orientation).toBeUndefined();
  });

  it("rejects what inspectImage rejects", async () => {
    await expectMediaError(normaliseSource(Buffer.from("<svg></svg>")), FORMAT_MESSAGE);
  });
});

describe("defaultCrop", () => {
  it.each(RATIOS)("is centred and has the exact %s ratio on landscape and portrait sources", (ratio) => {
    const sources: [number, number][] = [
      [3000, 1000],
      [1000, 3000],
      [1200, 1200],
    ];
    for (const [width, height] of sources) {
      const crop = defaultCrop(ratio, width, height);
      expect((crop.width * width) / (crop.height * height)).toBeCloseTo(RATIO_VALUES[ratio], 9);
      expect(crop.x + crop.width / 2).toBeCloseTo(0.5, 9);
      expect(crop.y + crop.height / 2).toBeCloseTo(0.5, 9);
      expect(Math.max(crop.width, crop.height)).toBeCloseTo(1, 9);
      expect(crop.width).toBeLessThanOrEqual(1);
      expect(crop.height).toBeLessThanOrEqual(1);
    }
  });
});

describe("variantKey", () => {
  const crop = { x: 0.1, y: 0.2, width: 0.5, height: 0.375 };

  it("is stable for equal crops and starts with the ratio", () => {
    expect(variantKey("4x3", crop)).toBe(variantKey("4x3", { ...crop }));
    expect(variantKey("4x3", crop)).toMatch(/^4x3-[0-9a-f]{10,}$/);
    expect(variantKey("1.91x1", null)).toBe(variantKey("1.91x1", null));
  });

  it("ignores differences below 4 decimals", () => {
    expect(variantKey("4x3", { ...crop, x: 0.10000001 })).toBe(variantKey("4x3", crop));
  });

  it("differs for different crops and ratios", () => {
    expect(variantKey("4x3", { ...crop, x: 0.11 })).not.toBe(variantKey("4x3", crop));
    expect(variantKey("4x3", null)).not.toBe(variantKey("4x3", crop));
    expect(variantKey("16x9", crop)).not.toBe(variantKey("4x3", crop));
  });
});

describe("variantWidths", () => {
  const full = { x: 0, y: 0, width: 1, height: 1 };

  it("keeps only widths up to the crop width in source pixels and is never empty", () => {
    expect(variantWidths("4x3", 800, 600, full)).toEqual([640]);
    expect(variantWidths("4x3", 2560, 1920, full)).toEqual([640, 1280, 1920]);
    expect(variantWidths("16x9", 1280, 720, null)).toEqual([640, 1280]);
    expect(variantWidths("1x1", 300, 300, null)).toEqual([300]);
  });

  it("filters by the crop, not the whole source", () => {
    // 4x5 default crop of a 2560x1707 source is about 1366 px wide.
    expect(variantWidths("4x5", 2560, 1707, null)).toEqual([640, 1280]);
    expect(variantWidths("4x3", 2560, 1920, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 })).toEqual([640, 1280]);
    expect(variantWidths("16x9", 2560, 1440, { x: 0, y: 0, width: 1, height: 1 })).toEqual([640, 1280, 1920]);
  });

  it("adds 1200 for the social image ratio", () => {
    expect(variantWidths("1.91x1", 2560, 1340, full)).toEqual([640, 1200, 1280, 1920]);
    expect(variantWidths("1.91x1", 800, 419, full)).toEqual([640, 1200]);
  });

  it("lists the favicon sizes", () => {
    expect(faviconWidths()).toEqual([192, 512]);
  });
});

describe("renderVariant", () => {
  it.each([
    ["4x3", 640, 480],
    ["16x9", 1280, 720],
    ["1x1", 192, 192],
    ["4x5", 640, 800],
    ["1.91x1", 1200, 628],
  ] as const)("renders %s at width %i as %ix%i WebP", async (ratio, width, height) => {
    const source = (await normaliseSource(await blank(2560, 1707).jpeg().toBuffer())).data;
    const output = await renderVariant(source, ratio, null, width);
    const meta = await sharp(output).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", width, height]);
  });

  it("renders the social image as a 1200x628 JPEG without metadata", async () => {
    // A source carrying EXIF and an ICC profile: none of it may reach the published file.
    const source = await blank(2560, 1707).jpeg().withMetadata({ exif: { IFD0: { Copyright: "Acme" } } }).toBuffer();
    expect((await sharp(source).metadata()).exif).toBeDefined();
    const output = await renderVariant(source, "1.91x1", null, 1200, "jpeg");
    const meta = await sharp(output).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1200, 628]);
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
  });

  it("renders the requested crop", async () => {
    // Left half red, right half blue: cropping the right half must give a blue image.
    const red = await sharp({ create: { width: 500, height: 500, channels: 3, background: "#ff0000" } })
      .png()
      .toBuffer();
    const source = await sharp({ create: { width: 1000, height: 500, channels: 3, background: "#0000ff" } })
      .composite([{ input: red, left: 0, top: 0 }])
      .webp()
      .toBuffer();
    const output = await renderVariant(source, "1x1", { x: 0.5, y: 0, width: 0.5, height: 1 }, 192);
    const [redChannel, , blueChannel] = (await sharp(output).stats()).channels;
    expect(redChannel?.mean).toBeLessThan(30);
    expect(blueChannel?.mean).toBeGreaterThan(220);
  });
});
