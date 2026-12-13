import { parseBrowseParams } from "@/lib/discovery/query";
import { listPublicPrompts } from "@/lib/server/discovery";
import { privateJson, withAuth } from "@/lib/server/api";

/**
 * GET /api/prompts?hub=&type=&access=&tag=&tag=&tool=&language=&q=&sort=&cursor=
 * `tag` may repeat (up to 3, all required); the response's `filters.tags` lists them.
 * One page of published public prompts (metadata only, never prompt text).
 * Signed-in users only, like every page except the landing page.
 */
export const GET = withAuth(async ({ request }) => {
  const query = parseBrowseParams(new URL(request.url).searchParams);
  const page = await listPublicPrompts(query);
  return privateJson({ sort: query.sort, filters: query.filters, ...page });
});
