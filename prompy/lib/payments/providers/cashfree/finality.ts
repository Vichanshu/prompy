/**
 * Whether an EXPIRED Cashfree order can still be paid. Expiry alone is not
 * final: an attempt started before it can still succeed. Only when every
 * attempt has ended without money is the order closed. Pure.
 */
const ENDED = new Set(["FAILED", "USER_DROPPED", "VOID", "CANCELLED", "NOT_ATTEMPTED"]);

export function expiredOrderState(payments: unknown): "closed" | "paid" | "unknown" {
  if (!Array.isArray(payments)) return "unknown";
  let open = false;
  for (const payment of payments) {
    const entity = payment as { payment_status?: unknown; is_captured?: unknown } | null;
    const status = entity?.payment_status;
    if (status === "SUCCESS" && entity?.is_captured !== false) return "paid";
    if (typeof status !== "string" || !ENDED.has(status)) open = true;
  }
  return open ? "unknown" : "closed";
}
