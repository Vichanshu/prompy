import { paymentPolicy } from "./policy";

export type FeeSplit = { feeBps: number; platformFeeMinor: number; creatorEarningsMinor: number };

/** A fee rate in basis points (1/100 of a percent): a whole number from 0 to the policy cap. */
export function isValidFeeBps(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= paymentPolicy.maxFeeBps;
}

/**
 * Splits an amount in whole minor units. The fee is rounded down, the creator
 * gets the rest, so the two parts always add up to the amount exactly.
 * Pure; the split is frozen on the order when it is created.
 */
export function splitFee(amountMinor: number, feeBps: number): FeeSplit {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new RangeError("amount must be a positive whole number");
  if (!isValidFeeBps(feeBps)) throw new RangeError("fee rate out of range");
  const platformFeeMinor = Math.floor((amountMinor * feeBps) / 10_000);
  return { feeBps, platformFeeMinor, creatorEarningsMinor: amountMinor - platformFeeMinor };
}
