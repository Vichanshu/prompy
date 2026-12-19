import { privateJson, withAuth } from "@/lib/server/api";
import { confirmTopUp } from "@/lib/server/wallet/topup";

type Context = { params: Promise<{ topUpId: string }> };

/** POST /api/me/wallet/topups/<id>/confirm: the server asks the provider what was paid. */
export const POST = withAuth<Context>(async ({ session, context }) => {
  const { topUpId } = await context.params;
  return privateJson(await confirmTopUp(session.user.id, topUpId));
});
