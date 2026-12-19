import { HttpError, privateJson, readJson, withAuth } from "@/lib/server/api";
import { savePayoutDetails } from "@/lib/server/wallet/payout";

const FIELDS = new Set(["method", "holderName", "phone", "accountNumber", "ifsc", "upiId"]);

/**
 * PUT /api/me/wallet/payout-details
 *
 * Saves where the signed-in user's withdrawals are paid. Answers with the
 * masked summary only.
 */
export const PUT = withAuth(async ({ request, session }) => {
  const body = await readJson(request, 2_000);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new HttpError(400, "Request body must be an object.");
  if (!Object.keys(body).every((key) => FIELDS.has(key))) throw new HttpError(400, "Send only payout details.");
  return privateJson(await savePayoutDetails(session.user.id, new Date(session.session.createdAt), body));
});
