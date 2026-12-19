import { privateJson, withAuth } from "@/lib/server/api";
import { getTopUp } from "@/lib/server/wallet/topup";

type Context = { params: Promise<{ topUpId: string }> };

/** GET /api/me/wallet/topups/<id>: the signed-in user's own top-up. */
export const GET = withAuth<Context>(async ({ session, context }) => {
  const { topUpId } = await context.params;
  return privateJson(await getTopUp(session.user.id, topUpId));
});
