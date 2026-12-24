/**
 * The ProMarket mark (task C-3, docs/design/brand/README.md): the navy tile with the yellow P and the pink dot, the
 * same drawing as `public/favicon.svg`. Decorative: the link or heading around it carries the name.
 */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      <rect width="200" height="200" rx="44" fill="#24185c" />
      <g transform="translate(10 10) scale(0.9)">
        <path
          fill="none"
          stroke="#ffd43b"
          strokeWidth="36"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M61 50V150M61 50H101A38 38 0 0 1 101 126H61"
        />
        <circle cx="139" cy="160" r="13" fill="#f06bb0" />
      </g>
    </svg>
  );
}
