// Helpers for database tests that need a purchase. They follow the path the
// payment webhook (issue 15) takes: an order, a captured payment for its
// exact amount, the order marked paid, then the entitlement service. No
// trigger is switched off, so a test cannot build a state production refuses.
import type { db as Db } from "@/lib/db";
import { grantEntitlementForPaidOrder } from "@/lib/server/entitlements";

type Client = typeof Db;

export type TestOrder = { orderId: string };

/** A new order in `created`, as checkout will make it. */
export async function createOrderForTest(
  db: Client,
  input: { buyerId: string; promptId: string; revisionId: string; amountMinor?: number },
): Promise<TestOrder> {
  const amount = input.amountMinor ?? 49900;
  const order = await db.purchaseOrder.create({
    data: {
      buyerId: input.buyerId,
      promptId: input.promptId,
      revisionId: input.revisionId,
      amountMinor: amount,
      currency: "INR",
      provider: "test",
      feeBps: 0,
      platformFeeMinor: 0,
      creatorEarningsMinor: amount,
    },
    select: { id: true },
  });
  return { orderId: order.id };
}

/** Records a captured payment for the order (amount defaults to the order's). */
export async function capturePaymentForTest(db: Client, orderId: string, amountMinor?: number) {
  const order = await db.purchaseOrder.findUniqueOrThrow({ where: { id: orderId }, select: { amountMinor: true } });
  await db.payment.create({
    data: {
      orderId,
      provider: "test",
      providerPaymentId: `test-pay-${crypto.randomUUID()}`,
      status: "captured",
      amountMinor: amountMinor ?? order.amountMinor,
      currency: "INR",
      capturedAt: new Date(),
    },
  });
}

export const markPaidForTest = (db: Client, orderId: string) =>
  db.purchaseOrder.update({ where: { id: orderId }, data: { status: "paid", paidAt: new Date() } });

/** A complete verified purchase: order, captured payment, paid, entitlement. */
export async function buyForTest(db: Client, input: { buyerId: string; promptId: string; revisionId: string }) {
  const { orderId } = await createOrderForTest(db, input);
  await capturePaymentForTest(db, orderId);
  await markPaidForTest(db, orderId);
  const result = await db.$transaction((tx) => grantEntitlementForPaidOrder(tx, { orderId }));
  return { orderId, ...result };
}

/** Removes every order, payment and entitlement for these prompts (audit rows stay: they are append-only). */
export async function deletePurchasesForTest(db: Client, promptIds: string[]) {
  await db.entitlement.deleteMany({ where: { promptId: { in: promptIds } } });
  await db.payment.deleteMany({ where: { order: { promptId: { in: promptIds } } } });
  await db.purchaseOrder.deleteMany({ where: { promptId: { in: promptIds } } });
}
