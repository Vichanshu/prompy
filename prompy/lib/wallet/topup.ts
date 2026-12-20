/** Top-up rules and amount parsing, shared by the form and the server. Pure. */

export const topUpPolicy = {
  currency: "INR",
  /** ₹10 to ₹50,000 in paise. */
  minMinor: 1_000,
  maxMinor: 5_000_000,
  /** The most added money a wallet may hold: ₹1,00,000. */
  maxBalanceMinor: 10_000_000,
  limits: { perMinute: 5, perDay: 20 },
} as const;

export function isTopUpAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= topUpPolicy.minMinor && value <= topUpPolicy.maxMinor;
}

/** Rupees as typed ("500" or "499.50") to paise, or null. No floating-point arithmetic. */
export function parseRupees(input: string): number | null {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

export type TopUpView = { topUpId: string; amountMinor: number; credited: boolean; reversed: boolean };
