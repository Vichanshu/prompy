import { isIP } from "node:net";

type HeaderReader = { get(name: string): string | null };

/**
 * The caller's address, for rate limits and the sign-in record. On Vercel the
 * platform sets x-vercel-forwarded-for itself, so it is preferred; the other
 * headers are fallbacks for local runs. Anything that is not a valid address
 * becomes "unknown".
 */
export function clientIp(headers: HeaderReader): string {
  const candidates = [
    headers.get("x-vercel-forwarded-for"),
    headers.get("x-real-ip"),
    headers.get("x-forwarded-for")?.split(",")[0],
  ];
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (value && value.length <= 64 && isIP(value)) return value;
  }
  return "unknown";
}

export const userAgentOf = (headers: HeaderReader): string =>
  (headers.get("user-agent") ?? "").slice(0, 300);
