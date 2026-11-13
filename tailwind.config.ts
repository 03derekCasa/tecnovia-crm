import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#EAF2FF",
          100: "#D6E6FF",
          200: "#ADCCFF",
          300: "#7FB0FF",
          400: "#3D8BF5",
          500: "#0A6CEB",
          600: "#0057D4",
          700: "#0047B0",
          800: "#00398C",
          900: "#002A66",
        },
        success: {
          50: "#F0FBCD",
          100: "#E9F8B7",
          200: "#DDF73E",
          300: "#DDF73E",
          400: "#D3F444",
          500: "#C9F24C",
          600: "#93B52C",
          700: "#5F7A0E",
          800: "#43580A",
          900: "#2F3E08",
        },
        clay: {
          50: "#FBE3DE",
          100: "#F7D0C8",
          500: "#E1543A",
          600: "#C9432D",
          700: "#A33420",
        },
        attention: {
          50: "#FCEFD8",
          100: "#F8E2B8",
          500: "#EDA122",
          600: "#C9840F",
          700: "#8A5A05",
        },
        // Neutral palette, named as in V2_4_UX_DESIGN_SYSTEM.md section 7.
        ink: {
          DEFAULT: "#111116",
          // Hover shade of ink buttons; not in the design doc, taken from existing usage.
          hover: "#2A2A31",
        },
        secondary: "#55545F",
        muted: "#8A8996",
        canvas: "#EFEFE4",
        panel: "#FFFFFF",
        card: "#F4F4F8",
        "surface-hover": "#E9E8F0",
        line: {
          soft: "#E3E2EC",
          strong: "#D2D1DD",
        },
        hatch: "#CFCEDB",
      },
      boxShadow: {
        soft: "0 10px 30px rgba(17, 17, 22, 0.06)",
        panel: "0 1px 2px rgba(17, 17, 22, 0.04)",
      },
    },
  },
  plugins: [],
};
export default config;
