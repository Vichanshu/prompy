import type { LocalPrompt, PublicationStatus } from "./domain";

const prefix = "prompy:demo:v1:";
export const storageKeys = {
  account: `${prefix}account`,
  /** Old browser-only stars; only ever deleted now. */
  legacyStars: `${prefix}stars`,
  /** Old browser-only reports; only ever deleted now. */
  legacyReports: `${prefix}reports`,
  prompts: `${prefix}prompts`,
} as const;

export function readArray<T>(
  key: string,
  isItem: (value: unknown) => value is T,
): T[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isItem).slice(0, 500) : [];
  } catch {
    return [];
  }
}

export const isString = (value: unknown): value is string =>
  typeof value === "string";

export function isLocalPrompt(value: unknown): value is LocalPrompt {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  const textFields = [
    "id",
    "title",
    "description",
    "promptText",
    "hub",
    "language",
    "exampleInput",
    "exampleOutput",
    "exampleModel",
    "usageInstructions",
    "requirements",
    "limitations",
    "attribution",
    "updatedAt",
  ];
  const validStrings = textFields.every(
    (field) => typeof item[field] === "string",
  );
  const validList = (field: string) =>
    Array.isArray(item[field]) && item[field].every(isString);
  const validPrice =
    item.priceMinor === null ||
    (typeof item.priceMinor === "number" &&
      Number.isFinite(item.priceMinor) &&
      item.priceMinor >= 0);
  return (
    validStrings &&
    validList("tags") &&
    validList("models") &&
    ["free", "paid"].includes(item.access as string) &&
    validPrice &&
    ["private", "public"].includes(item.visibility as string) &&
    [
      "draft",
      "submitted",
      "changes_requested",
      "rejected",
      "published",
      "archived",
    ].includes(item.status as string) &&
    typeof item.revision === "number" &&
    Number.isInteger(item.revision) &&
    item.revision > 0
  );
}

export function writeDemo(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const reviewStatuses: PublicationStatus[] = [
  "submitted",
  "changes_requested",
  "rejected",
  "published",
  "archived",
];
