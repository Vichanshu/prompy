/**
 * The trust label of a published version (issue #18), from real records only.
 * Reviewed: the version has an approving review decision. Tested: for at least
 * one model the newest record of this submission is a pass, so a newer fail for
 * that model takes it back. Otherwise Community. Same rules as the database
 * view admin_revision_labels. Pure.
 */
import type { Prisma } from "@/lib/generated/prisma/client";

/** What a label is worked out from. No notes, reviewer or tester: those are staff data. */
export const trustSelect = {
  submittedAt: true,
  reviewDecisions: { where: { decision: "approve" }, take: 1, select: { id: true } },
  tests: { select: { id: true, modelName: true, testedOn: true, outcome: true, submissionAt: true, createdAt: true } },
} satisfies Prisma.PromptRevisionSelect;

export type TrustRow = Prisma.PromptRevisionGetPayload<{ select: typeof trustSelect }>;

export type TrustLevel = "community" | "reviewed" | "tested";
export type Trust = { level: TrustLevel; tests: { model: string; testedOn: string }[] };

export const TRUST_LABEL: Record<TrustLevel, string> = { community: "Community", reviewed: "Reviewed", tested: "Tested" };
export const TRUST_MEANING: Record<TrustLevel, string> = {
  community: "Shared by a creator",
  reviewed: "Checked and approved by Prompy staff",
  tested: "Run by Prompy staff with the models and dates shown",
};

/** Newest record for each model, keeping those that passed. */
function passedTests({ submittedAt, tests }: TrustRow): Trust["tests"] {
  if (!submittedAt) return [];
  const newestFirst = tests
    .filter((test) => test.submissionAt?.getTime() === submittedAt.getTime() && test.modelName.trim())
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
  const newest = new Map<string, (typeof newestFirst)[number]>();
  for (const test of newestFirst) {
    const key = test.modelName.trim().toLowerCase();
    if (!newest.has(key)) newest.set(key, test);
  }
  return [...newest.values()]
    .filter((test) => test.outcome === "pass")
    .map((test) => ({ model: test.modelName.trim(), testedOn: test.testedOn.toISOString().slice(0, 10) }));
}

/** Null for a sample with no record: it was not shared by the community. */
export function trustOf(revision: TrustRow, isSample: boolean): Trust | null {
  const tests = passedTests(revision);
  if (tests.length) return { level: "tested", tests };
  if (revision.reviewDecisions.length) return { level: "reviewed", tests };
  return isSample ? null : { level: "community", tests };
}
