#!/usr/bin/env node
/**
 * Draws both apps' icons from the ProMarket mark (C-3, 2026-12-24): `docs/design/brand/promarket-mark-on-brand.svg`
 * (yellow P) on navy for the customer app, `promarket-mark.svg` (navy P) on sunny yellow for the professional console,
 * so the two icons are told apart on one phone. The PNGs are committed; run this again only when the mark or the
 * colours change:
 *
 *   pnpm --filter @promarket/e2e exec node scripts/pwa-icons.mjs
 *
 * It renders with `rsvg-convert` (librsvg) when it is installed, otherwise with Playwright's Chromium.
 *
 * Sizes, per app in `apps/<app>/public/`: `icons/icon-192.png` and `icon-512.png` (purpose any: a rounded square),
 * `icons/icon-maskable-512.png` (full bleed, the mark inside the 80% safe circle), `apple-touch-icon.png` (180,
 * full bleed: iOS rounds it itself), `favicon-32.png` and `favicon.svg`.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const brand = join(root, "docs/design/brand");

const apps = [
  { app: "client-web", mark: "promarket-mark-on-brand.svg", background: "#24185c" },
  { app: "admin-web", mark: "promarket-mark.svg", background: "#ffd43b" },
];

// The share of the icon's width the mark's 200-unit box takes. The mark's furthest point is 85 units from the centre
// of its box, so a maskable icon keeps it inside the 80% safe circle up to a box of 94% (docs/design/brand/README.md).
const rounded = { box: 0.8, radius: 0.225 };
const outputs = [
  { file: "icons/icon-192.png", size: 192, ...rounded },
  { file: "icons/icon-512.png", size: 512, ...rounded },
  { file: "icons/icon-maskable-512.png", size: 512, box: 0.72, radius: 0 },
  { file: "apple-touch-icon.png", size: 180, box: 0.8, radius: 0 },
  { file: "favicon-32.png", size: 32, box: 0.9, radius: 0.22 },
];

/** The mark's own paths, without its outer <svg>. */
function paths(svg) {
  const inner = /<svg[^>]*>([\s\S]*)<\/svg>/.exec(svg)?.[1];
  if (!inner) throw new Error("the mark is not an <svg>");
  return inner.trim();
}

/** One square SVG: the background (rounded or full bleed) and the mark centred at `box` of the width. */
function icon(markSvg, background, { box, radius }) {
  const scale = box;
  const offset = (200 - 200 * scale) / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">` +
    `<rect width="200" height="200" rx="${200 * radius}" fill="${background}"/>` +
    `<g transform="translate(${offset} ${offset}) scale(${scale})">${paths(markSvg)}</g></svg>`
  );
}

function hasRsvg() {
  try {
    execFileSync("rsvg-convert", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** Renders one SVG to a PNG of `size` pixels with librsvg. */
function rsvg(svg, size) {
  return execFileSync("rsvg-convert", ["-w", String(size), "-h", String(size)], { input: svg });
}

async function chromiumRenderer() {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  return {
    async render(svg, size) {
      const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
      await page.setContent(
        `<html><body style="margin:0;background:transparent">` +
          `<img alt="" width="${size}" height="${size}" style="display:block" ` +
          `src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}"></body></html>`,
      );
      await page.locator("img").evaluate((image) => image.decode());
      const png = await page.screenshot({ omitBackground: true });
      await page.close();
      return png;
    },
    close: () => browser.close(),
  };
}

const renderer = hasRsvg()
  ? { render: async (svg, size) => rsvg(svg, size), close: async () => {} }
  : await chromiumRenderer();
try {
  for (const { app, mark, background } of apps) {
    const markSvg = readFileSync(join(brand, mark), "utf8");
    const publicDir = join(root, "apps", app, "public");
    mkdirSync(join(publicDir, "icons"), { recursive: true });
    writeFileSync(join(publicDir, "favicon.svg"), icon(markSvg, background, { box: 0.9, radius: 0.22 }) + "\n");
    for (const { file, size, ...shape } of outputs) {
      writeFileSync(join(publicDir, file), await renderer.render(icon(markSvg, background, shape), size));
      console.log(`${app}/public/${file} ${size}x${size}`);
    }
  }
} finally {
  await renderer.close();
}
