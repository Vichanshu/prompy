/**
 * Username (profile handle) rules. Pure, so the settings form, the API and the
 * tests share one definition. The database adds the format CHECK and the
 * case-insensitive unique index (citext), which decide races.
 */

export const HANDLE_MIN = 3;
export const HANDLE_MAX = 30;
export const HANDLE_COOLDOWN_DAYS = 30;

/** Lowercase letters, digits and underscores; starts and ends with a letter or digit. */
const HANDLE_PATTERN = /^[a-z0-9][a-z0-9_]{1,28}[a-z0-9]$/;

/**
 * Names that would look like Prompy itself, a staff role, or a route. Kept in
 * code (not SQL) so it can grow; generated handles always end in a random
 * suffix, so they never collide with this list.
 */
const RESERVED = new Set([
  "about", "account", "accounts", "admin", "administrator", "api", "app", "auth",
  "billing", "blog", "checkout", "collections", "contact", "create", "creator",
  "creators", "dashboard", "docs", "explore", "help", "home", "hubs", "info",
  "legal", "library", "login", "logout", "me", "mod", "moderation", "moderator",
  "new", "null", "official", "owner", "practice", "privacy", "prompt", "prompts",
  "root", "security", "settings", "signin", "signup", "skills", "staff", "status",
  "support", "system", "tags", "team", "terms", "undefined", "user", "users",
  "workflows", "www",
]);

export type HandleCheck =
  | { ok: true; handle: string }
  | { ok: false; reason: string };

/** Trims, drops one leading "@" and lowercases. Returns null for non-strings. */
export function normalizeHandle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim().replace(/^@/, "").toLowerCase();
}

export function checkHandle(value: unknown, options: { official?: boolean } = {}): HandleCheck {
  const handle = normalizeHandle(value);
  if (handle === null) return { ok: false, reason: "Enter a username." };
  if (handle.length < HANDLE_MIN || handle.length > HANDLE_MAX) {
    return { ok: false, reason: `Use ${HANDLE_MIN} to ${HANDLE_MAX} characters.` };
  }
  if (!HANDLE_PATTERN.test(handle)) {
    return {
      ok: false,
      reason: "Use lowercase letters, numbers and underscores, starting and ending with a letter or number.",
    };
  }
  if (RESERVED.has(handle)) return { ok: false, reason: "That username is reserved." };
  if (!options.official && handle.includes("prompy")) {
    return { ok: false, reason: "Only the Prompy team can use \"prompy\" in a username." };
  }
  return { ok: true, handle };
}

/** True when a handle could be a profile URL at all (cheap check before a query). */
export function isHandleShaped(value: unknown): value is string {
  return typeof value === "string" && value.length <= HANDLE_MAX + 1 && /^[A-Za-z0-9_]+$/.test(value);
}

/** When the owner may change their handle again, or null when they may now. */
export function nextHandleChangeAt(changedAt: Date | null, now = new Date()): Date | null {
  if (!changedAt) return null;
  const next = new Date(changedAt.getTime() + HANDLE_COOLDOWN_DAYS * 86_400_000);
  return next > now ? next : null;
}
