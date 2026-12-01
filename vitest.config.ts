import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@server": fileURLToPath(new URL("./src", import.meta.url).href),
      "@": fileURLToPath(new URL("./web/src", import.meta.url).href),
    },
  },
  test: {
    include: ["test/**/*.test.ts", "web/src/**/*.test.ts"],
    environment: "node",
  },
});
