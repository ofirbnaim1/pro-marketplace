/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Static build only (ADR-0009, ADR-0024). Port 5173 matches ADMIN_APP_URL's
// default in the API, so local staff and admin invitation links open this app.
export default defineConfig({
  plugins: [react()],
  // For the first page's budget (tools/scripts/bundle-budget.mjs), which deletes it after reading.
  // Fonts stay files (board #686 W-2): a font inlined as data: would need `font-src data:` in the CSP.
  build: { manifest: true, assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined) },
  // Local development: `/api` goes to the API on this machine (`dotnet run --project backend/ProMarket.Api`), so the
  // app can call it at the same origin with VITE_API_URL empty (no CORS locally). PROMARKET_API_ORIGIN overrides.
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": { target: process.env.PROMARKET_API_ORIGIN ?? "http://localhost:5000", changeOrigin: false } },
  },
  preview: { port: 5173, strictPort: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
});
