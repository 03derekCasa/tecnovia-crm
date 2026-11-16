import { Bebas_Neue, Inter } from "next/font/google";

// Self-hosted by next/font; exposed as CSS variables the templates reference.
export const interFont = Inter({
  subsets: ["latin", "latin-ext"],
  display: "swap",
  variable: "--web-font-sans",
});

export const bebasFont = Bebas_Neue({
  weight: "400",
  subsets: ["latin", "latin-ext"],
  display: "swap",
  variable: "--web-font-display",
});
