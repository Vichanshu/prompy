/**
 * Orders, entitlements and purchase history (issue #55): statuses, filters, the revoke form
 * schema and the fixed messages. Pure, so it is tested without a database. The database
 * repeats every rule (`prompy_admin_revoke_entitlement`); this only keeps the pages honest.
 * Money is minor units end to end; `formatMoney` in `lib/format.ts` is the one formatter.
 */
import { z } from "zod";

import { isRealDay } from "../labels/rules";

export const ORDER_PAGE_SIZE = 50;

export const ORDER_STATUSES = ["created", "attempted", "paid", "failed", "cancelled", "expired"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  created: "Created", attempted: "Attempted", paid: "Paid", failed: "Failed", cancelled: "Cancelled", expired: "Expired",
};
/** A stored status as words; an unknown one is shown as it is, never hidden. */
export const orderStatusLabel = (status: string): string => (Object.hasOwn(ORDER_STATUS_LABEL, status) ? ORDER_STATUS_LABEL[status as OrderStatus] : status);

export const REVOKE_REASONS = ["chargeback", "fraud", "staff"] as const;
export type RevokeReason = (typeof REVOKE_REASONS)[number];
export const REVOKE_REASON_LABEL: Record<RevokeReason, string> = { chargeback: "Chargeback", fraud: "Fraud", staff: "Staff decision" };
export const revokeReasonLabel = (reason: string | null | undefined): string =>
  !reason ? "-" : Object.hasOwn(REVOKE_REASON_LABEL, reason) ? REVOKE_REASON_LABEL[reason as RevokeReason] : reason;

export const entitlementLabel = (status: string | null | undefined): string =>
  status === "active" ? "Active" : status === "revoked" ? "Revoked" : "None";

/** Which payments account an order came from. Sandbox orders are test money and never revenue. */
export const ORDER_ENVIRONMENTS = ["live", "sandbox"] as const;
export type OrderEnvironment = (typeof ORDER_ENVIRONMENTS)[number];
export const ORDER_ENVIRONMENT_LABEL: Record<OrderEnvironment, string> = { live: "Live orders", sandbox: "Test orders" };

export type OrderFilters = {
  env: OrderEnvironment | null; status: OrderStatus | null; from: string | null; to: string | null; paidFrom: string | null; buyer: string; prompt: string; ref: string; offset: number;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const TEXT = /^[A-Za-z0-9_.@:-]{1,80}$/;
const text = (value: string | undefined): string => (value && TEXT.test(value.trim()) ? value.trim() : "");
/** A real day the database can cast: PostgreSQL has no year 0, so "0000-01-01" is a real day to JavaScript but an error there. */
const day = (value: string | undefined): string | null => (value && isRealDay(value) && !value.startsWith("0000-") ? value : null);

/** Anything unexpected falls back to the default (every status, no filter, first page); it is never an error. */
export function parseOrderFilters(params: Record<string, string | string[] | undefined>): OrderFilters {
  const status = first(params.status);
  const env = first(params.env);
  const from = first(params.from);
  const to = first(params.to);
  const offset = Number(first(params.offset));
  return {
    env: (ORDER_ENVIRONMENTS as readonly string[]).includes(env ?? "") ? (env as OrderEnvironment) : null,
    status: (ORDER_STATUSES as readonly string[]).includes(status ?? "") ? (status as OrderStatus) : null,
    from: day(from),
    to: day(to),
    paidFrom: day(first(params.paidFrom)),
    buyer: text(first(params.buyer)),
    prompt: text(first(params.prompt)),
    ref: text(first(params.ref)),
    offset: Number.isInteger(offset) && offset > 0 && offset < 1_000_000 ? offset : 0,
  };
}

/** The query string for a filter set (and optionally another page or status), leaving defaults out. */
export function orderQuery(filters: OrderFilters, change: Partial<OrderFilters> = {}): string {
  const f = { ...filters, ...change };
  const query = new URLSearchParams();
  if (f.status) query.set("status", f.status);
  if (f.env) query.set("env", f.env);
  if (f.from) query.set("from", f.from);
  if (f.to) query.set("to", f.to);
  if (f.paidFrom) query.set("paidFrom", f.paidFrom);
  if (f.buyer) query.set("buyer", f.buyer);
  if (f.prompt) query.set("prompt", f.prompt);
  if (f.ref) query.set("ref", f.ref);
  if (f.offset > 0) query.set("offset", String(f.offset));
  const out = query.toString();
  return out ? `?${out}` : "";
}

export const isOrderId = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

/** `expected` is the entitlement's version (its `updated_at`) the page showed; one changed since is refused as stale. */
export const revokeSchema = z.strictObject({
  target: z.uuid(),
  order: z.uuid(),
  reason: z.enum(REVOKE_REASONS),
  expected: z.iso.datetime(),
  confirm: z.literal("yes"),
});

/** Total money per currency, never one sum across currencies. */
export function sumByCurrency(rows: { currency: string; amountMinor: number }[]): { currency: string; amountMinor: number }[] {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amountMinor);
  return [...totals].map(([currency, amountMinor]) => ({ currency, amountMinor })).sort((a, b) => a.currency.localeCompare(b.currency));
}

export const ORDER_ERRORS = {
  entitlement_stale: "This access was already revoked or changed. The page has been reloaded.",
  entitlement_not_found: "That access grant no longer exists.",
  entitlement_self: "This is your own purchase. Another admin has to handle it.",
  entitlement_reason: "Choose chargeback, fraud or staff decision.",
} as const;
export type OrderErrorKey = keyof typeof ORDER_ERRORS;

const CODES: [string, OrderErrorKey][] = [
  ["prompy_entitlement_stale", "entitlement_stale"],
  ["prompy_entitlement_not_found", "entitlement_not_found"],
  ["prompy_entitlement_self", "entitlement_self"],
  ["prompy_entitlement_reason", "entitlement_reason"],
];

/** Maps a database error to a fixed key, or null when it is not an order error. */
export function orderErrorKey(error: unknown): OrderErrorKey | null {
  const text = error instanceof Error ? error.message : String(error);
  for (const [code, key] of CODES) if (text.includes(code)) return key;
  return null;
}

export const ORDER_NOTICES = { revoked: "Access revoked. The buyer can no longer open the prompt's full text." } as const;

/** Only active access can be revoked, and never the admin's own. */
export function canRevoke(entitlement: { status: string | null; buyerId: string | null }, actorUserId: string): boolean {
  return entitlement.status === "active" && !(entitlement.buyerId !== null && entitlement.buyerId === actorUserId);
}
