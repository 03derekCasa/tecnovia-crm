import type { MediaRef } from "../document";

/** An image ready for <img>: `srcSet` (with `w` descriptors) when several widths exist. */
export type ResolvedImage = { src: string; srcSet?: string; width?: number; height?: number };

// Turns a media reference into the image to show for a viewport, or null when it cannot be shown.
export type MediaResolver = (ref: MediaRef | null | undefined, slot: "desktop" | "mobile") => ResolvedImage | null;

// Demo refs point at the placeholders bundled in public/web-demo; uploads are not resolvable here.
export const demoMediaResolver: MediaResolver = (ref) =>
  ref?.source === "demo" ? { src: `/web-demo/${ref.key}.svg` } : null;
