import type { LocalPrompt, PublicationStatus } from "./domain";

export type LocalReport = {
  id: string;
  promptId: string;
  reason: "inaccurate" | "copied" | "broken" | "other";
  detail: string;
  createdAt: string;
  status: "open" | "resolved";
};

const prefix = "prompy:demo:v1:";
export function storageKeysForUser(userId: string) {
  const userPrefix = `${prefix}${encodeURIComponent(userId)}:`;
  return {
    stars: `${userPrefix}stars`,
    prompts: `${userPrefix}prompts`,
    reports: `${userPrefix}reports`,
  } as const;
}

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

export function isLocalReport(value: unknown): value is LocalReport {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.promptId === "string" &&
    typeof item.detail === "string" &&
    typeof item.createdAt === "string" &&
    ["inaccurate", "copied", "broken", "other"].includes(
      item.reason as string,
    ) &&
    ["open", "resolved"].includes(item.status as string)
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
