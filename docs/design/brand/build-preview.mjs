#!/usr/bin/env node
// Builds docs/design/brand/preview.html: preview.src.html with the design system's real CSS inlined (tokens, base,
// components) and Rubik's Hebrew and Latin faces as data URIs, so the page shows the shipped look and opens by itself,
// offline, with no build and no server.
// Run after a token or component change:  node docs/design/brand/build-preview.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const css = join(here, "../../../packages/design-system/css");
const read = (file) => readFileSync(join(css, file), "utf8");
const fonts = join(here, "../../../packages/design-system/fonts");
// Rubik only (the mono and the stories' faces are not on this page); latin-ext is left out to keep the page small.
const rubik = read("fonts.css")
  .split(/(?=@font-face)/)
  .filter((block) => block.includes('"Rubik"') && !block.includes("latin-ext"))
  .map((block) =>
    block.replace(/url\("\.\.\/fonts\/([^"]+)"\)/, (_, file) => {
      const data = readFileSync(join(fonts, file)).toString("base64");
      return `url("data:font/woff2;base64,${data}")`;
    }),
  )
  .join("\n");
const designSystem = [
  rubik,
  read("tokens.css"),
  read("base.css").replace(/@import "\.\/fonts\.css";\n?/, ""),
  read("components.css"),
]
  .join("\n")
  .replace(/<\/style/gi, "<\\/style");
const source = readFileSync(join(here, "preview.src.html"), "utf8");
if (!source.includes("/* DESIGN-SYSTEM */")) throw new Error("preview.src.html has no /* DESIGN-SYSTEM */ marker");
const out = source.replace("/* DESIGN-SYSTEM */", () => designSystem);
writeFileSync(join(here, "preview.html"), out);
console.log(`wrote preview.html (${Math.round(out.length / 1024)} KiB)`);
