/**
 * Shows an audit entry's `data` as text, with anything that looks like a secret
 * hidden. Nothing secret is written to the log on purpose; this is the safety
 * net if a future action ever does. The result is plain text for display.
 */
const SECRET_KEY = /pass|token|secret|key|hash|cookie|authorization|credential|otp|code/i;
const MAX_DEPTH = 6;
const MAX_STRING = 500;
const MAX_ITEMS = 50;

function clean(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return "[too deep]";
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}… (cut)` : value;
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((item) => clean(item, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value).slice(0, MAX_ITEMS)) out[key] = SECRET_KEY.test(key) ? "[hidden]" : clean(item, depth + 1);
    return out;
  }
  return value;
}

export function describeData(data: unknown): string {
  if (data == null || (typeof data === "object" && Object.keys(data as object).length === 0)) return "(no details)";
  return JSON.stringify(clean(data, 0), null, 2);
}

/** A short single-line version for the list. */
export function summarizeData(data: unknown): string {
  const text = describeData(data);
  if (text === "(no details)") return "";
  const flat = text.replace(/\s+/g, " ");
  return flat.length > 120 ? `${flat.slice(0, 120)}…` : flat;
}
