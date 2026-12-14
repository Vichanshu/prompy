import { parseLibraryParams } from "@/lib/library/query";
import { countLibrary, listLibrary } from "@/lib/server/library";
import { apiError, privateJson, withAuth } from "@/lib/server/api";

/**
 * GET /api/me/library?scope=private|drafts|published&limit=&cursor=
 * One page of the signed-in user's own prompts (no prompt text), plus counts.
 */
export const GET = withAuth(async ({ request, session }) => {
  const url = new URL(request.url);
  const raw: Record<string, string | string[] | undefined> = {};
  for (const key of ["scope", "limit", "cursor"]) {
    const values = url.searchParams.getAll(key);
    if (values.length > 1) return apiError(400, `${key} can only be given once.`);
    raw[key] = values[0];
  }
  const parsed = parseLibraryParams(raw);
  if (!parsed.ok) return apiError(400, parsed.error);
  const { scope, limit, cursor } = parsed.params;
  const [page, counts] = await Promise.all([
    listLibrary(session.user.id, scope, limit, cursor),
    countLibrary(session.user.id),
  ]);
  return privateJson({ ...page, counts });
});
