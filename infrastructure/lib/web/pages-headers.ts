import developmentConfig from "../../config/development";
import { ProMarketEnvironmentConfig, ProMarketEnvironmentName } from "../../config/environment-config";
import productionConfig from "../../config/production";
import stagingConfig from "../../config/staging";
import { appContentSecurityPolicy } from "../edge/edge-stack";

const configs: Record<ProMarketEnvironmentName, ProMarketEnvironmentConfig> = {
  dev: developmentConfig,
  stg: stagingConfig,
  prod: productionConfig,
};

/**
 * The config whose Cognito domain and media bucket go into the CSP (#541 SR-37). Development when none is named, which
 * is what the dev deploy runs; staging and production must name theirs.
 */
export function pagesConfig(name: string | undefined): ProMarketEnvironmentConfig {
  if (name === undefined) {
    return developmentConfig;
  }
  if (!Object.hasOwn(configs, name)) {
    throw new Error(`unknown environment "${name}", expected one of ${Object.keys(configs).join(", ")}`);
  }
  return configs[name as ProMarketEnvironmentName];
}

/**
 * The `_headers` file Cloudflare Pages serves with the web apps (ADR-0027). It carries the same headers CloudFront
 * would: the apps' Content-Security-Policy (#133) and the managed SecurityHeadersPolicy (HSTS, nosniff, frame
 * options, referrer policy). The API is not same-origin there, so its origin joins connect-src.
 */
export function pagesHeadersFile(config: ProMarketEnvironmentConfig, apiUrl: string): string {
  const apiOrigin = new URL(apiUrl).origin;
  if (!apiOrigin.startsWith("https://")) {
    throw new Error(`the API URL must be https, got "${apiUrl}"`);
  }
  const headers = [
    `Content-Security-Policy: ${appContentSecurityPolicy(config, [apiOrigin])}`,
    "Strict-Transport-Security: max-age=31536000",
    "X-Content-Type-Options: nosniff",
    // DENY matches the CSP's frame-ancestors 'none' for browsers that read only the older header (SEC-2).
    "X-Frame-Options: DENY",
    "Referrer-Policy: strict-origin-when-cross-origin",
    // Sign-in and checkout are full-page redirects, never popups, so no other origin needs a window handle (SEC-2).
    "Cross-Origin-Opener-Policy: same-origin",
    // ProMarket uses no camera (the door scan left with the studio features, docs/57), microphone, location,
    // payments or devices (#541 SR-35, SEC-2).
    "Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=()",
  ];
  // Vite puts a content hash in every file name under /assets, so a browser may keep them for a year without asking
  // again. Pages' default (max-age=0, must-revalidate) cost one round trip per file on every open (perf audit,
  // 2026-10-20). index.html, sw.js, the manifest and the icons keep the default.
  const immutableAssets = ["/assets/*", "  Cache-Control: public, max-age=31536000, immutable"];
  return ["/*", ...headers.map((header) => `  ${header}`), ...immutableAssets, ""].join("\n");
}
