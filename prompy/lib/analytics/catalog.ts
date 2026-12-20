/**
 * The analytics event catalog (issue #99): every event Prompy may record, with
 * the only fields each may carry. Pure, and shared by the browser and the
 * server. docs/analytics.md says the same in words; a test keeps them in step,
 * and the database refuses a name that is not listed here.
 *
 * Never add a field that can hold search text, a full URL, a query string, an
 * email, a name, prompt text or a title.
 */

/** Page patterns, never real addresses. A test fails when a page is missing. */
export const ROUTES = [
  "/", "/auth", "/auth/forgot-password", "/auth/register", "/auth/reset-password", "/auth/verify-email", "/privacy",
  "/checkout/[slug]", "/checkout/order/[orderId]", "/collections", "/collections/[slug]", "/create",
  "/creator/[handle]", "/creator/[handle]/[kind]", "/creators", "/dashboard", "/dashboard/[section]",
  "/explore", "/hubs", "/hubs/[slug]", "/library", "/me", "/practice/[slug]", "/prompt/[slug]", "/settings",
  "/skills", "/tags", "/tags/[slug]", "/wallet", "/wallet/topup/[topUpId]", "/workflows",
  /** Anything else, such as a page that does not exist. */
  "other",
] as const;

/** API route patterns, for counting server errors only. A test fails when a `withAuth` route is missing. */
export const API_ROUTES = [
  "/api/creators/[handle]/follow",
  "/api/hubs",
  "/api/me/avatar",
  "/api/me/avatar/seed",
  "/api/me/checkout/[orderId]",
  "/api/me/checkout/[orderId]/confirm",
  "/api/me/library",
  "/api/me/profile",
  "/api/me/prompts",
  "/api/me/prompts/[id]",
  "/api/me/prompts/[id]/archive",
  "/api/me/prompts/[id]/restore",
  "/api/me/prompts/[id]/submit",
  "/api/me/prompts/[id]/update",
  "/api/me/prompts/[id]/visibility",
  "/api/me/prompts/[id]/withdraw",
  "/api/me/reports",
  "/api/me/stars/[promptId]",
  "/api/me/wallet/payout-details",
  "/api/me/wallet/purchases",
  "/api/me/wallet/topups",
  "/api/me/wallet/topups/[topUpId]",
  "/api/me/wallet/topups/[topUpId]/confirm",
  "/api/me/wallet/withdrawals",
  "/api/prompts",
  "/api/prompts/[slug]",
] as const;

export const DEVICES = ["mobile", "tablet", "desktop"] as const;
export const SEARCH_PLACES = ["explore", "hub", "tag", "skills", "workflows"] as const;
export const SEARCH_FILTERS = ["hub", "type", "access", "tags", "tool", "language", "maxPrice"] as const;
export const RESULT_BANDS = ["0", "1-5", "6-24", "25+"] as const;

type Field = { required?: boolean } & (
  | { kind: "uuid" }
  | { kind: "host" }
  | { kind: "tag" }
  | { kind: "bool" }
  | { kind: "number"; min: number; max: number }
  /** `browser` narrows what a browser may send, when the server sends the other values. */
  | { kind: "enum"; values: readonly string[]; browser?: readonly string[] }
  | { kind: "set"; values: readonly string[] }
);

/** What the server works out from the request itself. Never accepted from the browser. */
export type ContextField = "device" | "browser" | "os" | "country";

export type EventRule = {
  version: number;
  sources: readonly ("browser" | "server")[];
  /** Dropped when nobody is signed in. */
  membersOnly: boolean;
  fields: Record<string, Field>;
  context?: readonly ContextField[];
};

const route = { kind: "enum", values: ROUTES } as const;
const one = (...values: string[]) => ({ kind: "enum", values, required: true }) as const;

export const EVENTS = {
  page_view: {
    version: 1,
    sources: ["browser"],
    membersOnly: false,
    fields: {
      route: { ...route, required: true },
      promptId: { kind: "uuid" },
      hubId: { kind: "uuid" },
      /** The page before this one, inside the app. */
      from: route,
      searchId: { kind: "uuid" },
      /** The page a visitor wanted when they were sent to sign in. */
      intended: route,
      referrerHost: { kind: "host" },
      utmSource: { kind: "tag" },
      utmMedium: { kind: "tag" },
      utmCampaign: { kind: "tag" },
    },
    context: ["device", "browser", "os", "country"],
  },
  search_performed: {
    version: 1,
    sources: ["browser"],
    membersOnly: true,
    fields: {
      searchId: { kind: "uuid", required: true },
      place: one(...SEARCH_PLACES),
      hasText: { kind: "bool", required: true },
      filters: { kind: "set", values: SEARCH_FILTERS },
      results: one(...RESULT_BANDS),
      mode: one("hybrid", "keyword"),
    },
  },
  prompt_copied: {
    version: 1,
    sources: ["browser"],
    membersOnly: true,
    fields: { promptId: { kind: "uuid", required: true }, part: one("main", "variant", "example") },
  },
  star_changed: {
    version: 1,
    sources: ["server"],
    membersOnly: true,
    fields: { promptId: { kind: "uuid", required: true }, change: one("added", "removed") },
  },
  sign_in: {
    version: 1,
    sources: ["server"],
    membersOnly: true,
    fields: { method: one("email", "google", "github") },
  },
  library_action: {
    version: 1,
    sources: ["server", "browser"],
    membersOnly: true,
    // Private prompts: the action only, never which prompt.
    fields: { action: { kind: "enum", values: ["created", "copied", "deleted"], browser: ["copied"], required: true } },
  },
  prompt_submitted: {
    version: 1,
    sources: ["server"],
    membersOnly: true,
    fields: { submission: one("new", "update"), access: one("free", "paid") },
  },
  web_vital: {
    version: 1,
    sources: ["browser"],
    membersOnly: false,
    fields: {
      route: { ...route, required: true },
      vital: one("LCP", "INP", "CLS", "FCP", "TTFB"),
      /** Milliseconds, or the layout shift score for CLS. */
      amount: { kind: "number", min: 0, max: 60_000, required: true },
    },
    context: ["device"],
  },
  client_error: {
    version: 1,
    sources: ["browser"],
    membersOnly: false,
    fields: { route: { ...route, required: true }, error: one("page", "app", "chunk") },
  },
  server_error: {
    version: 1,
    sources: ["server"],
    membersOnly: false,
    fields: { route: { kind: "enum", values: [...ROUTES, ...API_ROUTES] }, error: one("page", "api", "action") },
  },
} as const satisfies Record<string, EventRule>;

export type EventName = keyof typeof EVENTS;
export const EVENT_NAMES = Object.keys(EVENTS) as EventName[];

export const MAX_BATCH = 10;
export const MAX_BATCH_BYTES = 8 * 1024;

export type EventValue = string | number | boolean | string[];
export type CleanEvent = { id: string; name: EventName; version: number; data: Record<string, EventValue> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// A host name only: no port, path or user, and it ends in letters, so an IP address never fits.
const HOST = /^(?=.{4,100}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,24}|xn--[a-z0-9-]{2,59})$/;
// Campaign words. No "@", "/", "=" or "%", and no long digit run, so an email, link or phone number never fits.
const TAG = /^[a-z0-9][a-z0-9 _.+-]{0,49}$/;
/** Nine digits in a row once separators are gone reads as a phone number. */
const PHONE_LIKE = /\d{9}/;

const asText = (value: unknown) => (typeof value === "string" && value.length <= 200 ? value.trim().toLowerCase() : "");

/** The value to store, or undefined when it breaks the field's rule. */
function cleanField(field: Field, value: unknown, source: "browser" | "server"): EventValue | undefined {
  switch (field.kind) {
    case "uuid": {
      const text = asText(value);
      return UUID.test(text) ? text : undefined;
    }
    case "host": {
      const text = asText(value).replace(/^www\./, "");
      return HOST.test(text) ? text : undefined;
    }
    case "tag": {
      const text = asText(value);
      return TAG.test(text) && !PHONE_LIKE.test(text.replace(/[ _.+-]/g, "")) ? text : undefined;
    }
    case "bool":
      return typeof value === "boolean" ? value : undefined;
    case "number":
      return typeof value === "number" && value >= field.min && value <= field.max
        ? Math.round(value * 1000) / 1000
        : undefined;
    case "enum": {
      const allowed = source === "browser" ? (field.browser ?? field.values) : field.values;
      return typeof value === "string" && allowed.includes(value) ? value : undefined;
    }
    case "set":
      return Array.isArray(value) ? field.values.filter((item) => value.includes(item)) : undefined;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * One event as it may be stored, or null when it must be dropped: an unknown
 * name or version, the wrong source, no valid id, or a required field missing.
 * Unknown fields and bad optional ones are left out.
 */
export function cleanEvent(raw: unknown, source: "browser" | "server"): CleanEvent | null {
  if (!isRecord(raw) || typeof raw.name !== "string" || !Object.hasOwn(EVENTS, raw.name)) return null;
  const name = raw.name as EventName;
  const rule: EventRule = EVENTS[name];
  if (raw.version !== rule.version || !rule.sources.includes(source)) return null;
  const id = asText(raw.id);
  if (!UUID.test(id)) return null;
  const given = isRecord(raw.data) ? raw.data : {};
  const data: Record<string, EventValue> = {};
  for (const [key, field] of Object.entries(rule.fields)) {
    const value = Object.hasOwn(given, key) ? cleanField(field, given[key], source) : undefined;
    if (value !== undefined) data[key] = value;
    else if (field.required) return null;
  }
  return { id, name, version: rule.version, data };
}

/** The valid events of a browser's request body, each id once. Anything past the batch limit is ignored. */
export function cleanBatch(body: unknown): CleanEvent[] {
  if (!isRecord(body) || !Array.isArray(body.events)) return [];
  const byId = new Map<string, CleanEvent>();
  for (const raw of body.events.slice(0, MAX_BATCH)) {
    const event = cleanEvent(raw, "browser");
    if (event && !byId.has(event.id)) byId.set(event.id, event);
  }
  return [...byId.values()];
}
