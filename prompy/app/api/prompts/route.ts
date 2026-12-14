import { parseBrowseParams } from "@/lib/discovery/query";
import { findPrompts } from "@/lib/server/browse";
import { privateJson, withAuth } from "@/lib/server/api";

/**
 * GET /api/prompts?hub=&type=&access=&max_price=&tag=&tag=&tool=&language=&q=&sort=&cursor=
 * `tag` may repeat (up to 3, all required); the response's `filters.tags` lists them.
 * One page of published public prompts (metadata only, never prompt text).
 * With `q`, results come from hybrid search and `search` says whether meaning
 * and keywords were used, or keywords only and why. Signed-in users only.
 */
export const GET = withAuth(async ({ request, session }) => {
  const query = parseBrowseParams(new URL(request.url).searchParams);
  const page = await findPrompts(query, { userId: session.user.id });
  return privateJson({ sort: query.sort, filters: query.filters, ...page });
});
