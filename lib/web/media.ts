import type { MediaRef } from "./document";

// Turns a media reference into an image URL for a viewport, or null when it cannot be shown.
export type MediaResolver = (ref: MediaRef | null | undefined, variant: "desktop" | "mobile") => string | null;

// Demo refs point at the placeholders bundled in public/web-demo; uploads are not resolvable here.
export const demoMediaResolver: MediaResolver = (ref) =>
  ref?.source === "demo" ? `/web-demo/${ref.key}.svg` : null;
