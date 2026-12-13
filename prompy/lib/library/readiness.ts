import type { MissingField } from "./types";

export const MISSING_LABEL: Record<MissingField, string> = {
  summary: "a description",
  body: "the prompt text",
  hub: "a hub",
};

/**
 * What is still missing before an owner can mark a prompt ready to publish.
 * A title always exists (a draft cannot be saved without one). The same rule
 * runs on the server before the change and on the list to show the reason.
 */
export function missingForReady(input: {
  summary: string;
  hasBody: boolean;
  hasActiveHub: boolean;
}): MissingField[] {
  const missing: MissingField[] = [];
  if (!input.summary.trim()) missing.push("summary");
  if (!input.hasBody) missing.push("body");
  if (!input.hasActiveHub) missing.push("hub");
  return missing;
}

export function describeMissing(missing: MissingField[]): string {
  const parts = missing.map((field) => MISSING_LABEL[field]);
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}
