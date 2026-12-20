/**
 * Marketplace rules for payments, in one place. Checkout and the checkout
 * page read these; change a number here, not in the services.
 */

export type CurrencyRule = {
  /** Digits after the decimal point in the currency's major unit (2 for INR). */
  exponent: number;
};

export const paymentPolicy = {
  /** Currencies Prompy sells in. Only these can be charged. */
  currencies: { INR: { exponent: 2 } } as Record<string, CurrencyRule>,
  /** Cheapest and dearest price that may be charged, in minor units (paise). */
  minPriceMinor: 100,
  maxPriceMinor: 10_000_000,
  /** How long a buyer has to pay before we treat the order as abandoned. */
  orderTtlMinutes: 30,
  /** Per buyer. */
  limits: {
    checkoutPerMinute: 10,
    checkoutPerDay: 30,
    confirmPerMinute: 12,
  },
  /** The platform fee may never exceed this share, whatever PLATFORM_FEE_BPS says. */
  maxFeeBps: 5000,
} as const;

export type PriceCheck = { ok: true } | { ok: false; reason: "currency" | "too_low" | "too_high" | "invalid" };

/** Whether a listed price may be charged. Pure. */
export function checkPrice(amountMinor: unknown, currency: unknown): PriceCheck {
  if (typeof amountMinor !== "number" || !Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    return { ok: false, reason: "invalid" };
  }
  if (typeof currency !== "string" || !Object.hasOwn(paymentPolicy.currencies, currency)) {
    return { ok: false, reason: "currency" };
  }
  if (amountMinor < paymentPolicy.minPriceMinor) return { ok: false, reason: "too_low" };
  if (amountMinor > paymentPolicy.maxPriceMinor) return { ok: false, reason: "too_high" };
  return { ok: true };
}
