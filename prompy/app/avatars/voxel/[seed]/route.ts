import { renderVoxelAvatar } from "@/lib/server/voxel-avatar";

/**
 * GET /avatars/voxel/<seed>: a generated DiceBear avatar as an image.
 * Pages show it with <img src>, never inline, and the headers stop the SVG
 * from ever running as a document. Seeds hold no private data and a seed's
 * picture never changes, so it can be cached for a year.
 */
export async function GET(_request: Request, context: { params: Promise<{ seed: string }> }) {
  const { seed } = await context.params;
  const svg = renderVoxelAvatar(seed);
  if (!svg) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
