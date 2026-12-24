# ProMarket brand: the logo, the mark and the style

> **Task C-3, 2026-12-24.** Replaces the logo and the "Warm Glass" colours copied from Tempo. The owner asked for the
> style of the Israeli investing app Blink (decision P-8 in `docs/claude-memory/decisions.md`). The identity is
> original: it borrows the feel (navy, sunny yellow, playful accents, bold type, round shapes), never Blink's logo,
> name, icon or artwork.

Open [`preview.html`](preview.html) in a browser to see everything below drawn with the design system's real CSS:
palette, type scale, buttons, chips, fields, cards, and two sample screens (customer search, business page) at 360 px
and at 1280 px, in light and dark. It works offline (Rubik is inlined). Rebuild it after a token or component change:

```sh
node docs/design/brand/build-preview.mjs   # preview.src.html + packages/design-system/css -> preview.html
```

## The mark

A rounded **P** with a **pink dot**: the P is drawn as one thick round stroke, the dot sits at its foot. Simple enough
to read at 16 px, friendly, and it stands for "Pro".

| File | What it is |
|---|---|
| `promarket-mark.svg` | Navy P (`#24185c`) and pink dot (`#f06bb0`), transparent. For light and yellow grounds. |
| `promarket-mark-on-brand.svg` | Yellow P (`#ffd43b`) and pink dot, transparent. For navy grounds. |
| `promarket-logo.svg` | The full logo: the navy tile with the yellow P, then the word "ProMarket" in Rubik 800. The word is live text (not outlined), so it needs Rubik or falls back to a bold sans. For sign-in pages, documents, slides. |

`viewBox="0 0 200 200"` with the mark centred. In the apps, the letter tile (`.tp-rail__logo`) is navy with a yellow
letter in light mode and yellow with a navy letter in dark mode, from tokens.

## App icons

The **mark only**, never the word. Drawn by `tests/e2e/scripts/pwa-icons.mjs` (librsvg's `rsvg-convert` when
installed, otherwise Playwright's Chromium); the PNGs are committed.

| App | Icon |
|---|---|
| Customer app (`apps/client-web`) | Yellow P on navy `#24185c` |
| Professional console (`apps/admin-web`) | Navy P on sunny yellow `#ffd43b` |

The two are told apart at a glance on one phone. Both manifests and `<meta name="theme-color">` use the page colour
`#f4f2fb` for `theme_color` and `background_color`.

**Safe area.** The mark's furthest point (the dot) is 85 units from the centre of its 200-unit box. A maskable icon
keeps everything inside the centred circle of 80% of its width when the box is at most 94% of the width; the script
uses 72% for maskable, 80% for `any` icons and the apple-touch-icon, 90% for favicons.

## Colour

All colours are tokens in `packages/design-system/tokens/tokens.json` (v5); the contrast check
(`pnpm --filter @promarket/design-system lint`) holds every text pair to WCAG AA in light and dark.

| Role | Token | Light | Notes |
|---|---|---|---|
| Brand, primary action | `brand` | `#24185c` navy | White on it 15:1. In dark mode the action turns yellow with navy text. |
| Accent | `rose` (name kept) | `#ffd43b` sunny yellow | Fills only: the highlight CTA (`tp-btn--rose`), stickers, blobs. **Never text on white**; navy text on it. |
| Playful secondary | `taupe` (name kept) | `#f06bb0` hot pink | Blobs, category dots, the pink card; navy text on it. |
| Fresh green | `sage`, `success` | `#1fa35b` | Open now, verified, progress. Text in green uses `success-ink` `#0c6a36`. |
| Page | `canvas` | `#f4f2fb` lavender-white | White cards stand out on it. |
| Cards | `surface`, `paper` | `#ffffff` | Large radius, soft navy-tinted shadow. |
| Ink | `ink`, `ink-muted` | `#1e1450`, `#514a78` | |
| Status | `success`, `warning`, `danger`, `info` | green, amber, red, blue | Always a word with the colour. |

The token **names** are the ones Tempo's components already use, so every component restyled without code changes.
The studio accents (`data-accent`) still exist for the white-label code being removed; the id `sage` now carries the
navy brand.

## Type

**Rubik** (SIL OFL, free) for all text and headings, weights 400, 500, 700 and 800, Hebrew and Latin, served with
the apps from `packages/design-system/fonts` (no Google Fonts request). Headings and display type are 700 to 800;
numbers (prices, ratings, counts) are bold and tabular. IBM Plex Mono stays for codes.

## Shapes and decoration

- Buttons and chips are pills; cards are 24 px radius (26 px from 768 px); fields are white with a soft line, 16 px radius.
- `.tp-band`: a navy section with white text; `<em>` inside turns yellow. For heroes and promos.
- `.tp-blob` (`--pink`, `--green`, `--soft`): large round shapes behind content, decorative only (`aria-hidden`). Keep
  them away from text of the same colour (yellow text never sits on a yellow blob).
- `.tp-sticker` (`--pink`, `--green`): a small tilted label ("new", "verified") on a card corner.
