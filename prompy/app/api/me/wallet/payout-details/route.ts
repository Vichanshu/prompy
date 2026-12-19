import { privateJson, readJson, withAuth } from "@/lib/server/api";
import { savePayoutDetails } from "@/lib/server/wallet/payout";

/**
 * PUT /api/me/wallet/payout-details
 *
 * Saves where the signed-in user's withdrawals are paid. Answers with the
 * masked summary only.
 */
export const PUT = withAuth(async ({ request, session }) => {
  const body = await readJson(request, 2_000);
  return privateJson(await savePayoutDetails(session.user.id, new Date(session.session.createdAt), body));
});
