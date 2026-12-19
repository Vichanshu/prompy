import { collectEvents } from "@/lib/server/analytics/collect";
import { HttpError } from "@/lib/server/http-error";
import { logServerError } from "@/lib/server/log";

/**
 * POST /api/events  { "events": [{ "id", "name", "version", "data" }] }
 *
 * The one place the browser sends analytics events to (docs/analytics.md).
 * Open to signed-out visitors. It always answers 204 with no body, so it tells
 * a caller nothing about what was stored and can never break a page.
 */
export async function POST(request: Request) {
  try {
    await collectEvents(request);
  } catch (error) {
    if (!(error instanceof HttpError)) logServerError("analytics collect error", error);
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
