"use server";

import { redirect } from "next/navigation";

import { isOrderId, revokeSchema } from "@/lib/orders/rules";
import { adminFormAction, finish } from "@/lib/server/admin-action";
import { revokeEntitlement } from "@/lib/server/orders";

/**
 * Revoking a buyer's access (admins only, with a fresh emailed code). It goes through
 * adminFormAction, then calls one audited database function that checks the actor and refuses
 * a stale change. The actor is always the signed-in person, never a form field. There is no
 * action that grants access: access comes only from a verified paid order.
 */
const revoke = adminFormAction({
  permission: "commerce.revoke",
  schema: revokeSchema,
  handler: ({ target, reason, expected }, actor) =>
    revokeEntitlement({ actorId: actor.prompyUserId, entitlementId: target, reason, expected: new Date(expected) }),
});

const field = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

/** Done: back to the order. Stale: back to the order, reloaded. Other refusals: back to the form with the reason. */
export async function revokeEntitlementAction(formData: FormData): Promise<void> {
  const order = field(formData, "order");
  if (!isOrderId(order)) redirect("/orders");
  const result = await revoke(formData);
  if (result.ok) redirect(`/orders/${order}?notice=revoked`);
  if (result.code === "entitlement_stale") redirect(`/orders/${order}?error=entitlement_stale`);
  finish(result, `/orders/${order}/revoke`, "revoked");
}
