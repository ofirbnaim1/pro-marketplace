/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";

// Writes the API origin into dist/_worker.js (SL-9): the Pages worker serves link previews to crawlers and needs the
// API base, which comes from the same VITE_API_URL the app is built with. Unset, the worker only passes through.
function promarketPreviewWorker(): Plugin {
  let apiUrl = "";
  let indexNowKey = "";
  let legalPublished = "";
  let outDir = "dist";
  return {
    name: "promarket-preview-worker",
    apply: "build",
    configResolved(config) {
      const env = loadEnv(config.mode, config.envDir || process.cwd(), "VITE_");
      apiUrl = (env.VITE_API_URL ?? "").replace(/\/+$/, "");
      // MKT-1: the IndexNow key the worker serves at /<key>.txt (docs/61 section 2); public by design, unset = no file.
      const key = env.VITE_INDEXNOW_KEY ?? "";
      indexNowKey = /^[A-Za-z0-9-]{8,128}$/.test(key) ? key : "";
      // LEGAL-1: the terms and privacy pages are indexable only when the build publishes them.
      legalPublished = env.VITE_LEGAL_PUBLISHED === "true" ? "true" : "";
      outDir = join(config.root, config.build.outDir);
    },
    closeBundle() {
      const file = join(outDir, "_worker.js");
      if (!existsSync(file)) return;
      writeFileSync(
        file,
        readFileSync(file, "utf8")
          .replace("__PROMARKET_API_URL__", apiUrl)
          .replace("__PROMARKET_INDEXNOW_KEY__", indexNowKey)
          .replace("__PROMARKET_LEGAL_PUBLISHED__", legalPublished),
      );
    },
  };
}

// Preloads the faces every first screen asks for anyway (Rubik Hebrew at 400, 500, 700 and 800 and Latin at 400, 700
// and 800, about 5 KB each) with the HTML instead of after the CSS: loaded late, `font-display: swap` redrew the home greeting in the real
// font after the fallback had wrapped it onto two lines, and the screen moved under the reader (a layout shift of
// 0.058 on a phone, task OPS-1).
function preloadTextFonts(): Plugin {
  let base = "/";
  return {
    name: "promarket-preload-text-fonts",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, context) {
        return Object.keys(context.bundle ?? {})
          .filter((file) =>
            /(^|\/)rubik-(hebrew-(400|500|700|800)|latin-(400|700|800))-normal-[\w-]+\.woff2$/.test(file),
          )
          .sort()
          .map((file) => ({
            tag: "link",
            attrs: { rel: "preload", as: "font", type: "font/woff2", href: base + file, crossorigin: "" },
            injectTo: "head" as const,
          }));
      },
    },
  };
}

// Local runs (tools/local/dev-all.mjs, docs/local-run/README.md): with PROMARKET_API_PROXY set, the dev server passes
// the API, the local sign-in page and local pictures through to the local API, so the app calls its own origin
// (VITE_API_URL empty) and needs no CORS.
// Plain `pnpm dev` (M-6) sends `/api` to http://localhost:5000 too; PROMARKET_API_ORIGIN overrides that default.
const apiProxy = process.env.PROMARKET_API_PROXY ?? process.env.PROMARKET_API_ORIGIN ?? "http://localhost:5000";
const localProxy = apiProxy
  ? Object.fromEntries(["/api", "/local-auth", "/local-media"].map((path) => [path, { target: apiProxy }]))
  : undefined;

// Static build only (ADR-0009, ADR-0024). Port 5174 matches CLIENT_APP_URL's
// default in the API, so local invitation and join links open this app.
// The deployed apps' security headers (infrastructure/lib/web/pages-headers.ts) on the dev and preview servers too, so a
// local scan (tools/security/zap-baseline.mjs, SEC-2) sees what production sends. The CSP stays deployment-only: Vite's
// dev client injects inline scripts that `script-src 'self'` would block.
const securityHeaders = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=()",
};

export default defineConfig({
  plugins: [react(), promarketPreviewWorker(), preloadTextFonts()],
  // For the first screen's budget (tools/scripts/bundle-budget.mjs), which deletes it after reading.
  // Fonts stay files (board #686 W-2): a font inlined as data: would need `font-src data:` in the CSP.
  build: { manifest: true, assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined) },
  server: { port: 5174, strictPort: true, proxy: localProxy, headers: securityHeaders },
  preview: { port: 5174, strictPort: true, headers: securityHeaders },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
  },
});
