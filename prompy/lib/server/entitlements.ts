import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";

/**
 * Granting and revoking access to paid prompts. This is the interface the
 * payment webhook (issue 15) calls after it has verified the provider's
 * signature and recorded a captured payment; nothing else may call it, and no
 * route exposes it. Browser redirects, client callbacks and ids sent by a
 * user never reach these functions.
 *
 * Both functions run inside the caller's transaction, so the payment, the
 * order's status and the entitlement commit together or not at all. Both are
 * idempotent, so a webhook delivered twice changes nothing the second time.
 *
 * The database is the last line (migration 20261216000000_entitlement_rules):
 * an order becomes paid only with a captured payment for its amount, an
 * entitlement needs a paid order for the same buyer and prompt, one active
 * entitlement per buyer and prompt, and a revoked entitlement stays revoked.
 *
 * Prompy does not issue refunds. An entitlement is revoked only for a
 * chargeback, fraud, or a staff decision.
 */

type Tx = Prisma.TransactionClient;

export const REVOKE_REASONS = ["chargeback", "fraud", "staff"] as const;
export type RevokeReason = (typeof REVOKE_REASONS)[number];

export type EntitlementErrorCode = "invalid_order_id" | "order_not_found" | "order_not_paid" | "buyer_deleted" | "no_entitlement";

/** A refusal the webhook should record and not retry. */
export class EntitlementError extends Error {
  readonly code: EntitlementErrorCode;

  constructor(code: EntitlementErrorCode) {
    super(`entitlement: ${code}`);
    this.name = "EntitlementError";
    this.code = code;
  }
}

export type EntitlementRow = {
  id: string;
  buyerId: string;
  promptId: string;
  orderId: string;
  status: "active" | "revoked";
};

export type GrantResult =
  /** A new entitlement for this order. */
  | { outcome: "granted"; entitlement: EntitlementRow }
  /** This order was already granted (a repeated webhook). */
  | { outcome: "existing"; entitlement: EntitlementRow }
  /**
   * The buyer already holds this prompt through another order. Nothing is
   * written. Issue 15 must refuse a second checkout before payment, since
   * there are no refunds; this outcome flags the case for staff if one slips through.
   */
  | { outcome: "duplicate"; entitlement: EntitlementRow };

export type RevokeResult = { outcome: "revoked" | "already_revoked"; entitlement: EntitlementRow };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const entitlementSelect = { id: true, buyerId: true, promptId: true, orderId: true, status: true } as const;

type LockedOrder = { id: string; buyer_id: string | null; prompt_id: string; revision_id: string; status: string };

/**
 * Locks the order row for the rest of the transaction (grant and revoke take
 * it first, so they run one after the other for one order) and returns it.
 */
async function lockOrder(tx: Tx, orderId: string): Promise<LockedOrder> {
  if (!UUID.test(orderId)) throw new EntitlementError("invalid_order_id");
  const rows = await tx.$queryRaw<LockedOrder[]>`
    SELECT "id", "buyer_id", "prompt_id", "revision_id", "status"::text AS "status"
      FROM "purchase_order" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
  const order = rows[0];
  if (!order) throw new EntitlementError("order_not_found");
  return order;
}

async function audit(tx: Tx, action: string, entitlementId: string, data: Prisma.InputJsonObject, actorId: string | null = null) {
  await tx.auditLog.create({
    data: { actorId, action, targetType: "entitlement", targetId: entitlementId, data },
  });
}

/**
 * Gives the order's buyer access to the prompt. The order must already be
 * `paid`, which the database allows only with a captured payment for its
 * exact amount and currency.
 */
export async function grantEntitlementForPaidOrder(tx: Tx, input: { orderId: string }): Promise<GrantResult> {
  const order = await lockOrder(tx, input.orderId);
  if (order.status !== "paid") throw new EntitlementError("order_not_paid");
  if (order.buyer_id === null) throw new EntitlementError("buyer_deleted");

  const existing = await tx.entitlement.findUnique({ where: { orderId: order.id }, select: entitlementSelect });
  if (existing) return { outcome: "existing", entitlement: existing };

  // Two different orders for the same buyer and prompt lock different order
  // rows, so this lock keeps their active check and insert in sequence.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`entitlement:${order.buyer_id}:${order.prompt_id}`}))`;
  const active = await tx.entitlement.findFirst({
    where: { buyerId: order.buyer_id, promptId: order.prompt_id, status: "active" },
    select: entitlementSelect,
  });
  if (active) return { outcome: "duplicate", entitlement: active };

  const entitlement = await tx.entitlement.create({
    data: {
      buyerId: order.buyer_id,
      promptId: order.prompt_id,
      revisionId: order.revision_id,
      orderId: order.id,
    },
    select: entitlementSelect,
  });
  await audit(tx, "entitlement.granted", entitlement.id, { orderId: order.id, promptId: order.prompt_id });
  return { outcome: "granted", entitlement };
}

/**
 * Takes access away for an order's entitlement: on the buyer's next request
 * the prompt is locked again. Copies the buyer already made cannot be pulled
 * back. Purchase history (order, payment, the revoked row) is kept.
 * `actorId` is the staff member for a staff decision, null for the webhook.
 */
export async function revokeEntitlementForOrder(
  tx: Tx,
  input: { orderId: string; reason: RevokeReason; actorId?: string | null; note?: string },
): Promise<RevokeResult> {
  if (!(REVOKE_REASONS as readonly string[]).includes(input.reason)) {
    throw new TypeError("Unknown revoke reason.");
  }
  const order = await lockOrder(tx, input.orderId);
  const current = await tx.entitlement.findUnique({ where: { orderId: order.id }, select: entitlementSelect });
  if (!current) throw new EntitlementError("no_entitlement");
  if (current.status !== "active") return { outcome: "already_revoked", entitlement: current };

  const entitlement = await tx.entitlement.update({
    where: { id: current.id },
    data: { status: "revoked", revokedAt: new Date(), revokeReason: input.reason },
    select: entitlementSelect,
  });
  const note = input.note?.trim().slice(0, 500);
  await audit(
    tx,
    "entitlement.revoked",
    entitlement.id,
    { orderId: order.id, promptId: order.prompt_id, reason: input.reason, ...(note ? { note } : {}) },
    input.actorId ?? null,
  );
  return { outcome: "revoked", entitlement };
}
