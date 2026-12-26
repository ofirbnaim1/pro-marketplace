// Real photographs for the twenty demo businesses of tools/database/seed-local-directory.sql, so a local run looks
// like a live directory: cards, business pages and the owner's console show trade photos instead of placeholders.
//
// The seed writes media rows without bytes (ids 00000000-0000-7000-9300-<n*100+k>); this writes the matching files
// into the local picture store (MEDIA_LOCAL_DIRECTORY), under the keys MediaKeys gives those ids (`media/<id>/...`:
// the ids carry no UUIDv7 time, so the key has no organization prefix). Local only. Photo credits and licences:
// tools/local/demo-photos/manifest.json.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const photos = join(dirname(fileURLToPath(import.meta.url)), "demo-photos");

/** The media id the seed gives picture k (1-based) of demo business n. */
export function demoPictureId(n, k) {
  return `00000000-0000-7000-9300-${String(n * 100 + k).padStart(12, "0")}`;
}

/** Writes every demo business picture into the store; returns how many pictures it wrote. */
export function installDemoPhotos(mediaRoot) {
  const { businesses } = JSON.parse(readFileSync(join(photos, "manifest.json"), "utf8"));
  let written = 0;
  for (const [n, files] of Object.entries(businesses)) {
    files.forEach((file, index) => {
      const folder = join(mediaRoot, "media", demoPictureId(Number(n), index + 1));
      mkdirSync(folder, { recursive: true });
      for (const size of ["large.webp", "small.webp"]) {
        copyFileSync(join(photos, file), join(folder, size));
        writeFileSync(join(folder, `${size}.type`), "image/webp");
      }
      written++;
    });
  }
  return written;
}

// `node tools/local/demo-photos.mjs [media folder]` installs them into a stack that is already running.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "..", "..", ".local", "media");
  if (!existsSync(root)) {
    console.error(`No picture store at ${root}; start the stack with pnpm dev:all first.`);
    process.exit(1);
  }
  console.log(`Demo photos: ${installDemoPhotos(root)} pictures in ${root}`);
}
