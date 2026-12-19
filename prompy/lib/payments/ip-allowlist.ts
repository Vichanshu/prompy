/**
 * Optional extra layer for the webhook route: when PAYMENT_WEBHOOK_ALLOWED_IPS
 * lists addresses (comma separated), only they may call it. The signature stays
 * the real gate; this only narrows who can reach the verification code. Pure.
 */
export function parseIpAllowlist(value: string | undefined): Set<string> | null {
  const items = (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length ? new Set(items) : null;
}

export function isAllowedIp(allowlist: Set<string>, ip: string | null): boolean {
  return ip !== null && allowlist.has(ip);
}
