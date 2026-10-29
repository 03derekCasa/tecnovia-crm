import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // tsconfig keeps JSX as-is for Next.js; tests that import .tsx (the PDF templates) need it compiled.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 30000,
    // Each DB file boots PGlite and applies migrations 0001-0009 in beforeAll, slow under parallel workers.
    hookTimeout: 60000,
  },
});
