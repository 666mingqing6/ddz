import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "shared")
    }
  },
  test: {
    include: ["tests/shared/**/*.test.ts", "tests/worker/**/*.test.ts", "tests/web/**/*.test.ts"],
    environment: "node"
  }
});
