/**
 * What changed between the live version and the one under review, field by
 * field. Pure, so it can be tested without a database. Text bodies are
 * compared separately by the line diff.
 */
export type Comparable = {
  title: string; summary: string; hubName: string | null; tags: string; language: string; intendedUse: string;
  requirements: string; usageInstructions: string; limitations: string; attribution: string | null;
  lockedPreview: string | null; bestModel: string | null; access: string; priceMinor: number | null; currency: string | null;
};

/**
 * Whether an update really changes what the buyer pays. The database view only
 * knows a price was proposed (a title-only update copies the current price), so
 * the effective values are compared here.
 */
export function priceChanged(
  live: { access: string; priceMinor: number | null; currency: string | null },
  next: { access: string; priceMinor: number | null; currency: string | null },
): boolean {
  if (live.access !== next.access) return true;
  return next.access === "paid" && (live.priceMinor !== next.priceMinor || live.currency !== next.currency);
}

export type FieldChange = { label: string; before: string; after: string };

const FIELDS: [string, (value: Comparable) => string][] = [
  ["Title", (v) => v.title],
  ["Summary", (v) => v.summary],
  ["Hub", (v) => v.hubName ?? ""],
  ["Tags", (v) => v.tags],
  ["Language", (v) => v.language],
  ["Best model", (v) => v.bestModel ?? ""],
  ["Intended use", (v) => v.intendedUse],
  ["Requirements", (v) => v.requirements],
  ["Usage instructions", (v) => v.usageInstructions],
  ["Limitations", (v) => v.limitations],
  ["Attribution", (v) => v.attribution ?? ""],
  ["Locked preview", (v) => v.lockedPreview ?? ""],
  ["Access", (v) => v.access],
  ["Price (minor units)", (v) => (v.priceMinor == null ? "" : `${v.priceMinor} ${v.currency ?? ""}`.trim())],
];

export function changedFields(live: Comparable, next: Comparable): FieldChange[] {
  const out: FieldChange[] = [];
  for (const [label, read] of FIELDS) {
    const before = read(live);
    const after = read(next);
    if (before !== after) out.push({ label, before: before || "(empty)", after: after || "(empty)" });
  }
  return out;
}

export type Placeholder = { key: string; label: string; hint: string; example: string };

/** The placeholders column is free-form JSON from a member: keep only well-formed string fields. */
export function readPlaceholders(value: unknown): Placeholder[] {
  if (!Array.isArray(value)) return [];
  const text = (item: unknown) => (typeof item === "string" ? item.slice(0, 300) : "");
  return value
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .slice(0, 50)
    .map((item) => ({ key: text(item.key), label: text(item.label), hint: text(item.hint), example: text(item.example) }))
    .filter((item) => item.key !== "");
}
