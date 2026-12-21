# Prompy toucan

The project owner supplied `prompy-toucan-source.png` for issue #132 (original
filename: Atlas Toucan P-Silhouette.png). Keep its transparent background and
the supplied artwork intact.

`prompy-toucan.webp` is the 192px display derivative. `app/icon.png` (64px) and
`app/apple-icon.png` (180px) are resized PNG derivatives registered by Next.js's
file-based metadata conventions. No external asset host is needed.

Shared copy is in `lib/brand.ts`. Header, footer and full-page loader use the
same `BrandMark`; its light backing is the `--brand-logo-bg` theme token.
