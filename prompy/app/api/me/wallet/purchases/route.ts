import { HttpError, privateJson, readJson, withAuth } from "@/lib/server/api";
import { buyWithWallet } from "@/lib/server/wallet/purchase";

/**
 * POST /api/me/wallet/purchases  { "promptId": "<uuid>", "priceMinor": 60000 }
 *
 * Buys the prompt with the signed-in user's wallet balance. priceMinor is the
 * price the buyer was shown; a different real price refuses the sale.
 */
export const POST = withAuth(async ({ request, session }) => {
  const body = await readJson(request, 2_000);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new HttpError(400, "Request body must be an object.");
  if (Object.keys(body).sort().join() !== "priceMinor,promptId") throw new HttpError(400, "Send only a promptId and a priceMinor.");
  const { promptId, priceMinor } = body as { promptId: unknown; priceMinor: unknown };
  return privateJson(await buyWithWallet(session.user.id, promptId, priceMinor));
});
