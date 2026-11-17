import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/web/contrast";
import {
  COLOR_ROLE_PAIRS,
  PALETTE_KEYS,
  PALETTES,
  paletteCssVars,
} from "@/lib/web/palettes";

const SPEC = {
  corporate_blue: {
    primary: "#174A7E", primaryStrong: "#0D3158", accent: "#2F6FED", secondary: "#B9D7F2",
    background: "#F4F7FB", surface: "#FFFFFF", text: "#142337", textMuted: "#5E6B7A",
    border: "#D8E0EA", onPrimary: "#FFFFFF", onAccent: "#FFFFFF",
  },
  natural_earth: {
    primary: "#365B45", primaryStrong: "#284536", accent: "#9C4F34", secondary: "#E4D7C6",
    background: "#F5F0E8", surface: "#FFFDFC", text: "#2A211C", textMuted: "#6C625B",
    border: "#D8CABA", onPrimary: "#FFFFFF", onAccent: "#FFFFFF",
  },
  creative_pulse: {
    primary: "#4C1D95", primaryStrong: "#351267", accent: "#F26B4A", secondary: "#A7D8F0",
    background: "#F7F4FC", surface: "#FFFFFF", text: "#171525", textMuted: "#665F73",
    border: "#DDD6E8", onPrimary: "#FFFFFF", onAccent: "#171525",
  },
};

describe("contrastRatio", () => {
  it("returns 21 for white on black", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 2);
  });
  it("matches the spec measurement for accent on background", () => {
    expect(contrastRatio("#2F6FED", "#F4F7FB")).toBeCloseTo(4.23, 2);
  });
});

describe("PALETTES", () => {
  it("has the spec HEX values and labels", () => {
    expect(PALETTE_KEYS).toEqual(["corporate_blue", "natural_earth", "creative_pulse"]);
    for (const key of PALETTE_KEYS) expect(PALETTES[key].tokens).toEqual(SPEC[key]);
    expect(PALETTES.corporate_blue.label).toBe("Azul corporativo");
    expect(PALETTES.natural_earth.label).toBe("Tierra natural");
    expect(PALETTES.creative_pulse.label).toBe("Pulso creativo");
  });
  it("emits 11 kebab-case css vars", () => {
    const vars = paletteCssVars(PALETTES.corporate_blue);
    expect(Object.keys(vars)).toHaveLength(11);
    expect(vars["--web-primary-strong"]).toBe("#0D3158");
    expect(vars["--web-on-accent"]).toBe("#FFFFFF");
  });
});

describe("COLOR_ROLE_PAIRS", () => {
  it("every role pair passes for all 9 combinations", () => {
    for (const key of PALETTE_KEYS) {
      for (const pair of COLOR_ROLE_PAIRS) {
        const t = PALETTES[key].tokens;
        const ratio = contrastRatio(t[pair.fg], t[pair.bg]);
        expect(ratio, `${key} ${pair.fg}/${pair.bg} (${pair.use})`).toBeGreaterThanOrEqual(
          pair.kind === "text" ? 4.5 : 3,
        );
      }
    }
  });
});
