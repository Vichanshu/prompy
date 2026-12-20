import "server-only";
import { db } from "@/lib/db";
import { splitFee } from "@/lib/payments/fees";
import { checkPrice, paymentPolicy } from "@/lib/payments/policy";
import { getActivePayments, getProviderByName, storedEnvironment } from "@/lib/payments/registry";
import { listingSelect } from "@/lib/prompt-detail/serialize";
import { planPurchase } from "@/lib/wallet/rules";
import { grantEntitlementForPaidOrder } from "../entitlements";
import { HttpError } from "../http-error";
import { logServerError } from "../log";
import { confirmOrder } from "../payments/confirm";
import { PAYMENT_TX } from "../payments/transaction";
import { decidePromptAccess } from "../prompt-access";
import { addToWindow } from "../rate-limit";
import { applyEntry, lockWallets } from "./ledger";

/**
 * Buys a paid prompt with wallet balance. One transaction debits the buyer,
 * credits the creator (price minus the platform fee), records a paid order and
 * grants access; if any step fails, none of them happens.
 *
 * The buyer sends the prompt id and the price they were shown. The price
 * charged always comes from the database, and a difference refuses the sale.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The "provider" recorded on an order paid from the wallet. No gateway has this name. */
export const WALLET_PROVIDER = "wallet";

async function enforceLimits(buyerId: string) {
  const { checkoutPerMinute, checkoutPerDay } = paymentPolicy.limits;
  if ((await addToWindow(`checkout:m:${buyerId}`, 60)) > checkoutPerMinute) {
    throw new HttpError(429, "Too many attempts. Wait a minute and try again.");
  }
  if ((await addToWindow(`checkout:d:${buyerId}`, 86_400)) > checkoutPerDay) {
    throw new HttpError(429, "Too many purchase attempts today. Try again tomorrow.");
  }
}

/**
 * An order left open at a gateway (from before purchases moved to the wallet)
 * could still be paid. It is closed there first, so nobody is charged twice.
 */
async function closeOpenGatewayOrder(buyerId: string, promptId: string) {
  const open = await db.purchaseOrder.findFirst({
    where: { buyerId, promptId, status: { in: ["created", "attempted"] } },
    select: { id: true, provider: true },
  });
  if (!open) return;
  const provider = getProviderByName(open.provider);
  let closed: "closed" | "paid";
  try {
    if (!provider) throw new Error("provider_not_configured");
    closed = await provider.closeOrder(open.id);
  } catch (error) {
    logServerError("wallet purchase close error", error);
    throw new HttpError(502, "An earlier payment for this prompt could not be checked. Try again in a moment.");
  }
  if (closed === "paid") {
    await confirmOrder(buyerId, open.id).catch(() => null);
    throw new HttpError(409, "Your earlier payment went through. Reload the page to open the prompt.");
  }
  await db.purchaseOrder.updateMany({
    where: { id: open.id, status: { in: ["created", "attempted"] } },
    data: { status: "cancelled" },
  });
}

export async function buyWithWallet(buyerId: string, requestedId: unknown, shownPriceMinor: unknown) {
  const payments = getActivePayments();
  if (!payments) throw new HttpError(503, "Purchases are not open yet.");
  if (typeof requestedId !== "string" || !UUID.test(requestedId)) throw new HttpError(404, "That prompt is not available.");
  // One spelling of the id, so two requests always take the same lock.
  const promptId = requestedId.toLowerCase();

  await enforceLimits(buyerId);

  const listing = await db.prompt.findUnique({ where: { id: promptId }, select: listingSelect });
  const decision = listing ? await decidePromptAccess(listing, buyerId) : null;
  if (!listing || !decision || !decision.listed) throw new HttpError(404, "That prompt is not available.");
  if (listing.access !== "paid") throw new HttpError(409, "This prompt is free.");
  if (decision.isOwner) throw new HttpError(409, "You cannot buy your own prompt.");
  if (decision.entitled) throw new HttpError(409, "You already own this prompt.");
  if (!checkPrice(listing.priceMinor, listing.currency).ok) throw new HttpError(409, "This prompt cannot be bought right now.");
  const amountMinor = listing.priceMinor!;
  if (shownPriceMinor !== amountMinor) throw new HttpError(409, "The price changed. Reload the page and check it again.");
  const currency = listing.currency!;
  const creatorId = listing.ownerId;
  if (!creatorId) throw new HttpError(409, "This prompt cannot be bought right now.");
  const revisionId = decision.revisionId;
  const split = splitFee(amountMinor, payments.feeBps);

  await closeOpenGatewayOrder(buyerId, promptId);

  const orderId = await db.$transaction(async (tx) => {
    // One purchase of a prompt at a time per buyer, so a double click cannot pay twice.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`checkout:${buyerId}:${promptId}`}))`;

    const fresh = await tx.prompt.findUnique({
      where: { id: promptId },
      select: { priceMinor: true, currency: true, publishedRevisionId: true, status: true, visibility: true },
    });
    if (
      !fresh ||
      fresh.status !== "published" ||
      fresh.visibility !== "public" ||
      fresh.priceMinor !== amountMinor ||
      fresh.currency !== currency ||
      fresh.publishedRevisionId !== revisionId
    ) {
      throw new HttpError(409, "This prompt changed. Reload the page and try again.");
    }
    const owned = await tx.entitlement.findFirst({ where: { buyerId, promptId, status: "active" }, select: { id: true } });
    if (owned) throw new HttpError(409, "You already own this prompt.");

    const wallets = await lockWallets(tx, [buyerId, creatorId]);
    const plan = planPurchase(wallets.get(buyerId)!, amountMinor);
    if (!plan) throw new HttpError(409, "Your wallet balance is too low. Add money and try again.");

    const order = await tx.purchaseOrder.create({
      data: {
        buyerId,
        promptId,
        revisionId,
        amountMinor,
        currency,
        provider: WALLET_PROVIDER,
        // Wallet money came in through the gateway, so its account decides whether this is a test.
        environment: storedEnvironment(payments.provider),
        feeBps: split.feeBps,
        platformFeeMinor: split.platformFeeMinor,
        creatorEarningsMinor: split.creatorEarningsMinor,
      },
      select: { id: true },
    });
    await tx.payment.create({
      data: {
        orderId: order.id,
        provider: WALLET_PROVIDER,
        providerPaymentId: `wallet:${order.id}`,
        status: "captured",
        amountMinor,
        currency,
        method: "wallet",
        capturedAt: new Date(),
      },
    });
    await tx.purchaseOrder.update({ where: { id: order.id }, data: { status: "paid", paidAt: new Date() } });

    for (const [bucket, part] of [["spend", plan.fromSpend], ["earnings", plan.fromEarnings]] as const) {
      if (part === 0) continue;
      await applyEntry(tx, buyerId, {
        bucket,
        kind: "purchase",
        amountMinor: -part,
        reference: order.id,
        idempotencyKey: `purchase:${order.id}:${bucket}`,
      });
    }
    await applyEntry(tx, creatorId, {
      bucket: "earnings",
      kind: "sale",
      amountMinor: split.creatorEarningsMinor,
      reference: order.id,
      idempotencyKey: `sale:${order.id}`,
    });

    const grant = await grantEntitlementForPaidOrder(tx, { orderId: order.id });
    // Another order granted access meanwhile: roll everything back rather than charge twice.
    if (grant.outcome === "duplicate") throw new HttpError(409, "You already own this prompt.");
    await tx.auditLog.create({
      data: { actorId: null, action: "wallet.purchase", targetType: "purchase_order", targetId: order.id, data: { amountMinor } },
    });
    return order.id;
  }, PAYMENT_TX);

  return { orderId, promptSlug: listing.slug };
}
