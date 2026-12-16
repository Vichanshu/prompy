import { HttpError, privateJson, readJson, withAuth } from "@/lib/server/api";
import { startCheckout } from "@/lib/server/payments/checkout";

/**
 * POST /api/me/checkout  { "promptId": "<uuid>" }
 *
 * Starts a purchase for the signed-in buyer and returns what the browser needs
 * to open the payment window. The buyer sends only a prompt id: price,
 * version and fee come from the database. Nothing here grants access.
 */
export const POST = withAuth(async ({ request, session }) => {
  const body = await readJson(request, 2_000);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new HttpError(400, "Request body must be an object.");
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== "promptId") throw new HttpError(400, "Send only a promptId.");
  return privateJson(await startCheckout(session.user.id, (body as { promptId: unknown }).promptId));
});
