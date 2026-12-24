/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";

// Writes the API origin into dist/_worker.js (SL-9): the Pages worker serves link previews to crawlers and needs the
// API base, which comes from the same VITE_API_URL the app is built with. Unset, the worker only passes through.
function promarketPreviewWorker(): Plugin {
  let apiUrl = "";
  let outDir = "dist";
  return {
    name: "promarket-preview-worker",
    apply: "build",
    configResolved(config) {
      apiUrl = (loadEnv(config.mode, config.envDir || process.cwd(), "VITE_").VITE_API_URL ?? "").replace(/\/+$/, "");
      outDir = join(config.root, config.build.outDir);
    },
    closeBundle() {
      const file = join(outDir, "_worker.js");
      if (!existsSync(file)) return;
      writeFileSync(file, readFileSync(file, "utf8").replace("__PROMARKET_API_URL__", apiUrl));
    },
  };
}

// Static build only (ADR-0009, ADR-0024). Port 5174 matches CLIENT_APP_URL's
// default in the API, so local invitation and join links open this app.
export default defineConfig({
  plugins: [react(), promarketPreviewWorker()],
  // For the first screen's budget (tools/scripts/bundle-budget.mjs), which deletes it after reading.
  // Fonts stay files (board #686 W-2): a font inlined as data: would need `font-src data:` in the CSP.
  build: { manifest: true, assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined) },
  // Local development: `/api` goes to the API on this machine (`dotnet run --project backend/ProMarket.Api`), so the
  // app can call it at the same origin with VITE_API_URL empty (no CORS locally). PROMARKET_API_ORIGIN overrides.
  server: {
    port: 5174,
    strictPort: true,
    proxy: { "/api": { target: process.env.PROMARKET_API_ORIGIN ?? "http://localhost:5000", changeOrigin: false } },
  },
  preview: { port: 5174, strictPort: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
});
