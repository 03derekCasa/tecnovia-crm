import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    testTimeout: 30000,
    // Each DB file boots PGlite and applies migrations 0001-0009 in beforeAll, slow under parallel workers.
    hookTimeout: 60000,
  },
});
