import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

function txtModulePlugin() {
  return {
    name: "txt-module-loader",
    enforce: "pre" as const,
    load(id: string) {
      const cleanId = id.split("?")[0] ?? id;
      if (!cleanId.endsWith(".txt")) return null;
      const content = readFileSync(cleanId, "utf8");
      return `export default ${JSON.stringify(content)};`;
    },
  };
}

export default defineConfig({
  plugins: [txtModulePlugin()],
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
