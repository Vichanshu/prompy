import "server-only";

import { db } from "@/lib/db";

/**
 * Reads for the test records (from two admin views) and the one audited write
 * (`prompy_admin_record_test`, which checks the actor and every rule). The admin role
 * has no write grant on `revision_test`.
 */
export type TestRecord = { testId: string; revisionId: string; version: number; model: string; testedOn: string; outcome: string; notes: string | null; testerHandle: string | null; createdAt: Date; isCurrent: boolean };
export type RevisionLabels = { revisionId: string; version: number; state: string; reviewed: boolean; tested: boolean; passes: number; fails: number; submittedAt: Date | null; earlierRecords: number };
type Row = Record<string, unknown>;

const toRecord = (r: Row): TestRecord => ({
  testId: String(r.test_id), revisionId: String(r.revision_id), version: Number(r.version), model: String(r.model_name),
  testedOn: (r.tested_on as Date).toISOString().slice(0, 10), outcome: String(r.outcome), notes: (r.notes as string | null) ?? null,
  testerHandle: (r.tester_handle as string | null) ?? null, createdAt: r.created_at as Date, isCurrent: Boolean(r.is_current),
});

/** Newest first. One prompt's records across all its versions. */
export async function testsForPrompt(promptId: string): Promise<TestRecord[]> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT "test_id", "revision_id", "version", "model_name", "tested_on", "outcome", "notes", "tester_handle", "created_at", "is_current"
      FROM "admin_revision_tests" WHERE "prompt_id" = ${promptId}::uuid ORDER BY "created_at" DESC, "test_id" DESC LIMIT 200`;
  return rows.map(toRecord);
}

export async function labelsForPrompt(promptId: string): Promise<RevisionLabels[]> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT "revision_id", "version", "state", "reviewed", "tested", "passes", "fails", "submitted_at", "earlier_records" FROM "admin_revision_labels"
     WHERE "prompt_id" = ${promptId}::uuid ORDER BY "version" DESC`;
  return rows.map((r) => ({ revisionId: String(r.revision_id), version: Number(r.version), state: String(r.state), reviewed: Boolean(r.reviewed), tested: Boolean(r.tested), passes: Number(r.passes), fails: Number(r.fails), submittedAt: (r.submitted_at as Date | null) ?? null, earlierRecords: Number(r.earlier_records) }));
}

export async function recordTest(input: { actorId: string; revisionId: string; submittedAt: Date; model: string; testedOn: string; outcome: "pass" | "fail"; notes: string }): Promise<string> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "prompy_admin_record_test"(${input.actorId}, ${input.revisionId}::uuid, ${input.submittedAt}::timestamptz, ${input.model}, ${input.testedOn}::date, ${input.outcome}, ${input.notes})::text AS "id"`;
  return rows[0]?.id ?? "";
}
