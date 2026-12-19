/**
 * Pure rules of the wallet ledger. The database enforces the same ones
 * (migration 20261219000000_wallet_ledger); these give clear errors first.
 */

export type WalletBucket = "spend" | "earnings";

export type WalletEntryKind =
  | "topup"
  | "purchase"
  | "sale"
  | "chargeback"
  | "withdrawal_hold"
  | "withdrawal_release"
  | "adjustment";

export type EntryInput = {
  bucket: WalletBucket;
  kind: WalletEntryKind;
  /** Signed paise: positive adds, negative takes. */
  amountMinor: number;
  /** What caused it (an order, payment or withdrawal id). */
  reference: string;
  /** One per source event, so a retry or replay is applied once. */
  idempotencyKey: string;
};

/** The largest single movement; also keeps balances far inside the integer column. */
export const MAX_ENTRY_MINOR = 100_000_000;

const SHAPES: Record<WalletEntryKind, { bucket: WalletBucket | null; sign: 1 | -1 | 0 }> = {
  topup: { bucket: "spend", sign: 1 },
  purchase: { bucket: null, sign: -1 },
  sale: { bucket: "earnings", sign: 1 },
  chargeback: { bucket: null, sign: -1 },
  withdrawal_hold: { bucket: "earnings", sign: -1 },
  withdrawal_release: { bucket: "earnings", sign: 1 },
  adjustment: { bucket: null, sign: 0 },
};

const text = (value: unknown) => typeof value === "string" && value.length >= 1 && value.length <= 200;

export function isValidEntry(input: EntryInput): boolean {
  if (!Object.hasOwn(SHAPES, input.kind)) return false;
  const shape = SHAPES[input.kind];
  if (input.bucket !== "spend" && input.bucket !== "earnings") return false;
  if (shape.bucket && shape.bucket !== input.bucket) return false;
  const amount = input.amountMinor;
  if (!Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) > MAX_ENTRY_MINOR) return false;
  if (shape.sign !== 0 && Math.sign(amount) !== shape.sign) return false;
  return text(input.reference) && text(input.idempotencyKey);
}

/** Only money the gateway took back may push a balance below zero. */
export function leavesEnough(balanceMinor: number, input: Pick<EntryInput, "kind" | "amountMinor">): boolean {
  return input.amountMinor > 0 || input.kind === "chargeback" || balanceMinor + input.amountMinor >= 0;
}

/**
 * How a purchase is paid: added money first, then earnings. A spend balance
 * below zero (a chargeback) counts against earnings. Null when not enough. Pure.
 */
export function planPurchase(balances: { spendMinor: number; earningsMinor: number }, priceMinor: number) {
  if (!Number.isSafeInteger(priceMinor) || priceMinor <= 0) return null;
  const fromSpend = Math.min(priceMinor, Math.max(0, balances.spendMinor));
  const fromEarnings = priceMinor - fromSpend;
  if (balances.spendMinor + balances.earningsMinor < priceMinor || fromEarnings > balances.earningsMinor) return null;
  return { fromSpend, fromEarnings };
}
