export const DEFAULT_AFTER_AUTH = "/dashboard";

const AUTH_PAGES = /^\/auth(\/|$|\?)/;

/**
 * Returns a same-origin relative path or the default destination. Rejects
 * absolute URLs, protocol-relative URLs, backslash tricks, control characters,
 * API routes and auth pages (to avoid loops).
 */
export function safeRedirect(
  value: string | string[] | null | undefined,
  fallback = DEFAULT_AFTER_AUTH,
): string {
  if (typeof value !== "string" || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  try {
    const base = "http://prompy.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return fallback;
    const path = `${url.pathname}${url.search}${url.hash}`;
    if (path.startsWith("/api/") || AUTH_PAGES.test(path)) return fallback;
    return path;
  } catch {
    return fallback;
  }
}

/** Builds the sign-in URL that returns the visitor to `next` afterwards. */
export const signInHref = (next: string) =>
  `/auth?next=${encodeURIComponent(safeRedirect(next))}`;
