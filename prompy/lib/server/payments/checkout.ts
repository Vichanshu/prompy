import "server-only";
import { db } from "@/lib/db";
import { checkPrice, paymentPolicy } from "@/lib/payments/policy";
import { splitFee } from "@/lib/payments/fees";
import { getActivePayments } from "@/lib/payments/registry";
import { ProviderError, type CheckoutSession } from "@/lib/payments/types";
import { listingSelect } from "@/lib/prompt-detail/serialize";
import { HttpError } from "../http-error";
import { serverEnv } from "../env";
import { logServerError } from "../log";
import { decidePromptAccess } from "../prompt-access";
import { addToWindow } from "../rate-limit";
import { confirmOrder } from "./confirm";
import { PAYMENT_TX } from "./transaction";

/**
 * Starts a purchase: checks the buyer may buy, makes (or reuses) our order,
 * has the payment provider create its side, and returns what the browser
 * needs to open the payment window. It grants nothing: access comes only from
 * a verified payment (see record.ts).
 *
 * The buyer sends only a prompt id. Price, version, currency and fee all come
 * from the database.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFETY_MARGIN_MS = 60_000;

export type CheckoutStart = {
  orderId: string;
  amountMinor: number;
  currency: string;
  checkout: CheckoutSession;
};

async function enforceLimits(buyerId: string) {
  const { checkoutPerMinute, checkoutPerDay } = paymentPolicy.limits;
  if ((await addToWindow(`checkout:m:${buyerId}`, 60)) > checkoutPerMinute) {
    throw new HttpError(429, "Too many attempts. Wait a minute and try again.");
  }
  if ((await addToWindow(`checkout:d:${buyerId}`, 86_400)) > checkoutPerDay) {
    throw new HttpError(429, "Too many purchase attempts today. Try again tomorrow.");
  }
}

type PreparedOrder = {
  id: string;
  amountMinor: number;
  currency: string;
  createdAt: Date;
  providerOrderId: string | null;
};

export async function startCheckout(buyerId: string, requestedId: unknown): Promise<CheckoutStart> {
  const payments = getActivePayments();
  if (!payments) throw new HttpError(503, "Purchases are not open yet.");
  if (typeof requestedId !== "string" || !UUID.test(requestedId)) throw new HttpError(404, "That prompt is not available.");
  const promptId = requestedId.toLowerCase();
  const origin = serverEnv.authUrl;
  if (!origin) throw new HttpError(503, "Purchases are not open yet.");

  await enforceLimits(buyerId);

  const listing = await db.prompt.findUnique({ where: { id: promptId }, select: listingSelect });
  const decision = listing ? await decidePromptAccess(listing, buyerId) : null;
  if (!listing || !decision || !decision.listed) throw new HttpError(404, "That prompt is not available.");
  if (listing.access !== "paid") throw new HttpError(409, "This prompt is free.");
  if (decision.isOwner) throw new HttpError(409, "You cannot buy your own prompt.");
  if (decision.entitled) throw new HttpError(409, "You already own this prompt.");
  const price = checkPrice(listing.priceMinor, listing.currency);
  if (!price.ok) throw new HttpError(409, "This prompt cannot be bought right now.");
  const amountMinor = listing.priceMinor!;
  const currency = listing.currency!;
  const revisionId = decision.revisionId;
  const split = splitFee(amountMinor, payments.feeBps);

  // Runs under a per-buyer-and-prompt lock, so two clicks cannot make two orders. An open order
  // that is out of date is replaced only after the provider has closed it (closedOrderId), so
  // the buyer can never pay two live sessions for one prompt.
  const prepare = (closedOrderId: string | null) =>
    db.$transaction(async (tx): Promise<{ order: PreparedOrder } | { stale: string }> => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`checkout:${buyerId}:${promptId}`}))`;

      // The price or version may have changed since we read it: use only what is true now.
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

      const open = await tx.purchaseOrder.findFirst({
        where: { buyerId, promptId, status: { in: ["created", "attempted"] } },
        select: { id: true, amountMinor: true, currency: true, revisionId: true, provider: true, createdAt: true, providerOrderId: true },
      });
      // Checked after the open-order lookup on purpose: a payment that settles in between is then
      // seen here, instead of leaving neither an entitlement nor an open order in view.
      const owned = await tx.entitlement.findFirst({ where: { buyerId, promptId, status: "active" }, select: { id: true } });
      if (owned) throw new HttpError(409, "You already own this prompt.");
      if (open) {
        const stillFresh = Date.now() < open.createdAt.getTime() + paymentPolicy.orderTtlMinutes * 60_000 - SAFETY_MARGIN_MS;
        const same =
          open.provider === payments.provider.id &&
          open.revisionId === revisionId &&
          open.amountMinor === amountMinor &&
          open.currency === currency;
        if (same && stillFresh) return { order: open };
        // Out of date or abandoned: it may be replaced only once the provider no longer accepts payment for it.
        if (open.id !== closedOrderId) return { stale: open.id };
        const cancelled = await tx.purchaseOrder.updateMany({
          where: { id: open.id, status: { in: ["created", "attempted"] } },
          data: { status: "cancelled" },
        });
        if (cancelled.count === 0) throw new HttpError(409, "Your earlier order just changed. Reload the page and try again.");
      }

      return {
        order: await tx.purchaseOrder.create({
          data: {
            buyerId,
            promptId,
            revisionId,
            amountMinor,
            currency,
            provider: payments.provider.id,
            feeBps: split.feeBps,
            platformFeeMinor: split.platformFeeMinor,
            creatorEarningsMinor: split.creatorEarningsMinor,
          },
          select: { id: true, amountMinor: true, currency: true, createdAt: true, providerOrderId: true },
        }),
      };
    }, PAYMENT_TX);

  let prepared = await prepare(null);
  if ("stale" in prepared) {
    const staleId = prepared.stale;
    let closed: "closed" | "paid";
    try {
      closed = await payments.provider.closeOrder(staleId);
    } catch (error) {
      logServerError("checkout close error", error);
      throw new HttpError(502, "Payments are unavailable right now. Try again in a moment.");
    }
    if (closed === "paid") {
      // Record it now rather than wait for the webhook, which may never arrive.
      const view = await confirmOrder(buyerId, staleId).catch(() => null);
      if (view?.unlocked) throw new HttpError(409, "Your earlier payment went through. Reload the page to open the prompt.");
      throw new HttpError(409, "A payment for your earlier attempt is being confirmed. Check your purchases in a minute.");
    }
    prepared = await prepare(staleId);
    if ("stale" in prepared) throw new HttpError(409, "Another checkout is in progress. Try again in a moment.");
  }
  const order = prepared.order;

  try {
    // The provider call is outside the transaction. It is idempotent per order id, so a retry returns the same order.
    const providerOrder = await payments.provider.createOrder({
      orderId: order.id,
      amountMinor: order.amountMinor,
      currency: order.currency,
      buyerId,
      returnUrl: `${origin}/checkout/order/${order.id}`,
      notifyUrl: origin.startsWith("https://") ? `${origin}/api/webhooks/${payments.provider.id}` : null,
      expiresAt: new Date(order.createdAt.getTime() + paymentPolicy.orderTtlMinutes * 60_000),
    });
    // Another checkout may have closed this order while the provider was being called. Its session
    // is handed out only if the order is still open; otherwise it is closed at the provider too.
    const stillOpen = await db.purchaseOrder.updateMany({
      where: { id: order.id, status: { in: ["created", "attempted"] } },
      data: { providerOrderId: order.providerOrderId ?? providerOrder.providerOrderId },
    });
    if (stillOpen.count === 0) {
      await payments.provider.closeOrder(order.id).catch((error) => logServerError("checkout close error", error));
      throw new HttpError(409, "This checkout was replaced. Reload the page and try again.");
    }
    return { orderId: order.id, amountMinor: order.amountMinor, currency: order.currency, checkout: providerOrder.checkout };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    logServerError("checkout provider error", error);
    if (error instanceof ProviderError && !error.retryable) {
      throw new HttpError(502, "Payments could not be started for this prompt. Please contact support.");
    }
    throw new HttpError(502, "Payments are unavailable right now. Try again in a moment.");
  }
}
