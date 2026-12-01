import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: r("."),
  base: "/dashboard/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": r("./src"),
      "@server": r("../src"),
    },
  },
  build: {
    outDir: r("../public/dashboard"),
    emptyOutDir: true,
    target: "es2023",
    // CSP 禁止内联脚本，关闭内联 modulepreload polyfill
    modulePreload: { polyfill: false },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "framework",
              test: /\/node_modules\/(react|@tanstack\/)/,
            },
            {
              name: "ui-vendor",
              test: /\/node_modules\/(@base-ui\/|@phosphor-icons\/)/,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: { "/dashboard/api": "http://localhost:8790" },
  },
});
