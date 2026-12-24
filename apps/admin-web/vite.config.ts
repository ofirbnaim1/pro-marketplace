/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Local runs (tools/local/dev-all.mjs, docs/local-run/README.md): with PROMARKET_API_PROXY set, the dev server passes
// the API, the local sign-in page and local pictures through to the local API, so the app calls its own origin
// (VITE_API_URL empty) and needs no CORS.
// Plain `pnpm dev` (M-6) sends `/api` to http://localhost:5000 too; PROMARKET_API_ORIGIN overrides that default.
const apiProxy = process.env.PROMARKET_API_PROXY ?? process.env.PROMARKET_API_ORIGIN ?? "http://localhost:5000";
const localProxy = apiProxy
  ? Object.fromEntries(["/api", "/local-auth", "/local-media"].map((path) => [path, { target: apiProxy }]))
  : undefined;

// Static build only (ADR-0009, ADR-0024). Port 5173 matches ADMIN_APP_URL's
// default in the API, so local staff and admin invitation links open this app.
export default defineConfig({
  plugins: [react()],
  // For the first page's budget (tools/scripts/bundle-budget.mjs), which deletes it after reading.
  // Fonts stay files (board #686 W-2): a font inlined as data: would need `font-src data:` in the CSP.
  build: { manifest: true, assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined) },
  server: { port: 5173, strictPort: true, proxy: localProxy },
  preview: { port: 5173, strictPort: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
});
