/**
 * Payout details: what a creator types, checked the same way in the browser
 * and on the server. Pure; holds no secrets.
 */

export const payoutPolicy = {
  /** Saving or changing details needs a sign-in no older than this. */
  freshSignInMinutes: 60,
  /** After a change, withdrawals wait this long (enforced with withdrawals, #90). */
  changeWaitHours: 48,
  savesPerDay: 5,
  /** The smallest withdrawal. */
  minWithdrawalMinor: 10_000,
  /** Money from a sale can be withdrawn after this many days, to cover disputes. */
  earningsHoldDays: 7,
} as const;

export type PayoutDetails = { holderName: string; phone: string } & (
  | { method: "bank"; accountNumber: string; ifsc: string }
  | { method: "upi"; upiId: string }
);

export type PayoutCheck = { ok: true; details: PayoutDetails } | { ok: false; message: string };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export function checkPayoutDetails(input: unknown): PayoutCheck {
  const no = (message: string): PayoutCheck => ({ ok: false, message });
  if (typeof input !== "object" || input === null || Array.isArray(input)) return no("Send your payout details.");
  const raw = input as Record<string, unknown>;

  const holderName = text(raw.holderName).replace(/\s+/g, " ");
  if (!/^[\p{L}][\p{L}\p{M} .'-]{1,99}$/u.test(holderName)) return no("Enter the account holder's name as the bank has it.");
  const phone = text(raw.phone).replace(/[\s-]/g, "").replace(/^\+91/, "");
  if (!/^[6-9]\d{9}$/.test(phone)) return no("Enter a 10-digit Indian mobile number.");

  if (raw.method === "bank") {
    const accountNumber = text(raw.accountNumber).replace(/\s/g, "");
    if (!/^\d{9,18}$/.test(accountNumber)) return no("Enter a bank account number of 9 to 18 digits.");
    const ifsc = text(raw.ifsc).toUpperCase();
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return no("Enter a valid IFSC code.");
    return { ok: true, details: { method: "bank", holderName, phone, accountNumber, ifsc } };
  }
  if (raw.method === "upi") {
    const upiId = text(raw.upiId).toLowerCase();
    if (!/^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,63}$/.test(upiId)) return no("Enter a valid UPI ID, like name@bank.");
    return { ok: true, details: { method: "upi", holderName, phone, upiId } };
  }
  return no("Choose a bank account or UPI.");
}

/** Safe to show and store in the clear: enough to recognise, not enough to pay. */
export function maskPayout(details: PayoutDetails): string {
  if (details.method === "bank") {
    return `Bank account ending ${details.accountNumber.slice(-4)}, IFSC ${details.ifsc}`;
  }
  const [name = "", bank = ""] = details.upiId.split("@");
  // At least one character of the name stays hidden, however short it is.
  return `UPI ${name.slice(0, Math.min(2, name.length - 1))}•••@${bank}`;
}

/**
 * What may be withdrawn now: earnings, less sales still inside the hold period,
 * less anything owed after a reversed payment (a negative added-money balance).
 */
export function withdrawableMinor(input: { earningsMinor: number; spendMinor: number; recentSalesMinor: number }): number {
  return Math.max(0, input.earningsMinor - input.recentSalesMinor - Math.max(0, -input.spendMinor));
}
