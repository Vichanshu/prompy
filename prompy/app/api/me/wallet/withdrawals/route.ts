import { HttpError, privateJson, readJson, withAuth } from "@/lib/server/api";
import { requestWithdrawal } from "@/lib/server/wallet/withdrawals";

/**
 * POST /api/me/wallet/withdrawals  { "amountMinor": 50000 }
 *
 * Asks staff to pay out earned money. The amount is held at once.
 */
export const POST = withAuth(async ({ request, session }) => {
  const body = await readJson(request, 500);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new HttpError(400, "Request body must be an object.");
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== "amountMinor") throw new HttpError(400, "Send only an amountMinor.");
  return privateJson(await requestWithdrawal(session.user.id, (body as { amountMinor: unknown }).amountMinor));
});
