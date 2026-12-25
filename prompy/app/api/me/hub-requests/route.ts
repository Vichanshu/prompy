import { privateJson, readJson, withAuth } from "@/lib/server/api";
import { HUB_REQUEST_MAX_BODY_BYTES } from "@/lib/hubs/request-validation";
import { fileHubRequest, listOwnHubRequests } from "@/lib/server/hub-requests";

/** GET /api/me/hub-requests: the caller's own hub requests, newest first. */
export const GET = withAuth(async ({ session }) => {
  return privateJson({ requests: await listOwnHubRequests(session.user.id) });
});

/** POST /api/me/hub-requests: ask for a hub that does not exist yet. */
export const POST = withAuth(async ({ request, session }) => {
  const body = await readJson(request, HUB_REQUEST_MAX_BODY_BYTES);
  const created = await fileHubRequest(session.user.id, body);
  return privateJson(created, 201);
});
