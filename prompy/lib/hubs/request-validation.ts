/**
 * Rules for asking for a new hub. Pure: used by the form (to count characters), the API
 * route and the tests. The database repeats the length checks, the repeat key and the
 * open-request limit, so a bug here can never store something it would refuse.
 */

export const HUB_REQUEST_NAME_MIN = 2;
export const HUB_REQUEST_NAME_MAX = 60;
export const HUB_REQUEST_REASON_MIN = 10;
export const HUB_REQUEST_REASON_MAX = 500;
/** How many requests a member can have waiting at once (also a database trigger). */
export const HUB_REQUEST_OPEN_LIMIT = 3;
/** New requests a member can send in 24 hours, counted from the first. */
export const HUB_REQUEST_PER_DAY = 5;
export const HUB_REQUEST_WINDOW_SECONDS = 24 * 60 * 60;
/** 500 characters at UTF-8's worst case plus the JSON envelope. */
export const HUB_REQUEST_MAX_BODY_BYTES = 8_192;

export const HUB_REQUEST_MESSAGES = {
  invalidPayload: "Send a name and a short reason.",
  unknownField: "Unexpected field in hub request.",
  nameShort: `Give the hub a name of at least ${HUB_REQUEST_NAME_MIN} characters.`,
  nameLong: `The name must be ${HUB_REQUEST_NAME_MAX} characters or fewer.`,
  nameSymbols: "Use letters and numbers in the name.",
  reasonShort: `Say why it is needed, in at least ${HUB_REQUEST_REASON_MIN} characters.`,
  reasonLong: `The reason must be ${HUB_REQUEST_REASON_MAX} characters or fewer.`,
  exists: "A hub with that name already exists. Choose it from the list.",
  alreadyOpen: "You already asked for that hub. An admin will review it.",
  openLimit: `You already have ${HUB_REQUEST_OPEN_LIMIT} requests waiting. Wait for a decision before asking for another.`,
  rateLimited: `You can send ${HUB_REQUEST_PER_DAY} hub requests in 24 hours. Try again later.`,
} as const;

/** One space between words, nothing at either end. */
export const tidyHubName = (value: string) => value.replace(/\s+/g, " ").trim();

/** The name in the form used to spot repeats. */
export const hubNameKey = (value: string) => tidyHubName(value).toLowerCase();

export type HubRequestInput = { name: string; reason: string };

export type HubRequestCheck =
  | { ok: true; data: HubRequestInput }
  | { ok: false; error: string };

const ALLOWED_KEYS = new Set(["name", "reason"]);

/** Length of text the way the database counts it: Unicode code points (not UTF-16 units). */
export const charCount = (value: string) => [...value].length;
const length = charCount;

/** The first `max` characters, counted as code points, so a form can cap input without splitting an emoji. */
export const clipChars = (value: string, max: number) => (charCount(value) <= max ? value : [...value].slice(0, max).join(""));

export function validateHubRequest(raw: unknown): HubRequestCheck {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: HUB_REQUEST_MESSAGES.invalidPayload };
  }
  const body = raw as Record<string, unknown>;
  if (Object.keys(body).some((key) => !ALLOWED_KEYS.has(key))) {
    return { ok: false, error: HUB_REQUEST_MESSAGES.unknownField };
  }
  if (typeof body.name !== "string" || typeof body.reason !== "string") {
    return { ok: false, error: HUB_REQUEST_MESSAGES.invalidPayload };
  }

  const name = tidyHubName(body.name);
  if (length(name) < HUB_REQUEST_NAME_MIN) return { ok: false, error: HUB_REQUEST_MESSAGES.nameShort };
  if (length(name) > HUB_REQUEST_NAME_MAX) return { ok: false, error: HUB_REQUEST_MESSAGES.nameLong };
  if (!/[\p{L}\p{N}]/u.test(name)) return { ok: false, error: HUB_REQUEST_MESSAGES.nameSymbols };

  const reason = body.reason.trim();
  if (length(reason) < HUB_REQUEST_REASON_MIN) return { ok: false, error: HUB_REQUEST_MESSAGES.reasonShort };
  if (length(reason) > HUB_REQUEST_REASON_MAX) return { ok: false, error: HUB_REQUEST_MESSAGES.reasonLong };

  return { ok: true, data: { name, reason } };
}

/** What the member sees about a request. */
export type OwnHubRequest = {
  id: string;
  name: string;
  status: "open" | "accepted" | "declined";
  /** The admin's note, shown only once decided. */
  note: string | null;
  createdAt: string;
};

export const HUB_REQUEST_STATUS_LABEL: Record<OwnHubRequest["status"], string> = {
  open: "Waiting for review",
  accepted: "Accepted",
  declined: "Declined",
};
