import { Bebas_Neue, Inter } from "next/font/google";

// Self-hosted by next/font; exposed as CSS variables the templates reference.
export const interFont = Inter({
  subsets: ["latin", "latin-ext"],
  display: "swap",
  variable: "--web-font-sans",
});

export const bebasFont = Bebas_Neue({
  weight: "400",
  // Only the campaign template uses it; do not preload it on every landing.
  preload: false,
  subsets: ["latin", "latin-ext"],
  display: "swap",
  variable: "--web-font-display",
});
