import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import { CURATION_STATUSES, type CurationStatus } from "../curation/rules";
import { readTags, type CuratedTag } from "../curation/tags";

/**
 * Reads and writes for the curation screen. Reads come from the `admin_curation_*` views and the
 * `hub` / `tag` tables; every change is one database function that checks the signed-in person
 * again, refuses a stale page, and writes the audit entry. The person is always the signed-in
 * staff member, never a form field.
 */

export type CurationItem = {
  id: string;
  sourceName: string;
  sourceUrl: string | null;
  externalId: string | null;
  license: string;
  credit: string | null;
  title: string;
  about: string;
  text: string;
  exampleInput: string | null;
  exampleOutput: string | null;
  hubId: string | null;
  hubName: string | null;
  language: string;
  bestModel: string | null;
  usageInstructions: string;
  requirements: string;
  limitations: string;
  tags: CuratedTag[];
  aiTools: CuratedTag[];
  status: CurationStatus;
  decidedBy: string | null;
  decidedByHandle: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  publishError: string | null;
  publishedPromptId: string | null;
  publishedSlug: string | null;
  publishedAt: Date | null;
  importedAt: Date;
  updatedAt: Date;
};

type Row = Record<string, unknown>;

const COLUMNS = Prisma.sql`"id", "source_name", "source_url", "external_id", "license", "credit", "title", "about", "prompt_text",
  "example_input", "example_output", "hub_id", "hub_name", "language", "best_model", "usage_instructions", "requirements",
  "limitations", "tags", "ai_tools", "status", "decided_by", "decided_by_handle", "decided_at", "decision_note",
  "publish_error", "published_prompt_id", "published_slug", "published_at", "imported_at", "updated_at"`;

const status = (value: unknown): CurationStatus => ((CURATION_STATUSES as readonly string[]).includes(value as string) ? (value as CurationStatus) : "pending");

const toItem = (r: Row): CurationItem => ({
  id: r.id as string,
  sourceName: r.source_name as string,
  sourceUrl: (r.source_url as string | null) ?? null,
  externalId: (r.external_id as string | null) ?? null,
  license: r.license as string,
  credit: (r.credit as string | null) ?? null,
  title: r.title as string,
  about: r.about as string,
  text: r.prompt_text as string,
  exampleInput: (r.example_input as string | null) ?? null,
  exampleOutput: (r.example_output as string | null) ?? null,
  hubId: (r.hub_id as string | null) ?? null,
  hubName: (r.hub_name as string | null) ?? null,
  language: r.language as string,
  bestModel: (r.best_model as string | null) ?? null,
  usageInstructions: r.usage_instructions as string,
  requirements: r.requirements as string,
  limitations: r.limitations as string,
  tags: readTags(r.tags),
  aiTools: readTags(r.ai_tools),
  status: status(r.status),
  decidedBy: (r.decided_by as string | null) ?? null,
  decidedByHandle: (r.decided_by_handle as string | null) ?? null,
  decidedAt: (r.decided_at as Date | null) ?? null,
  decisionNote: (r.decision_note as string | null) ?? null,
  publishError: (r.publish_error as string | null) ?? null,
  publishedPromptId: (r.published_prompt_id as string | null) ?? null,
  publishedSlug: (r.published_slug as string | null) ?? null,
  publishedAt: (r.published_at as Date | null) ?? null,
  importedAt: r.imported_at as Date,
  updatedAt: r.updated_at as Date,
});

export async function getItem(id: string): Promise<CurationItem | null> {
  const rows = await db.$queryRaw<Row[]>`SELECT ${COLUMNS} FROM "admin_curation_item" WHERE "id" = ${id}::uuid`;
  return rows[0] ? toItem(rows[0]) : null;
}

/** The next card: the oldest waiting prompt, or the oldest one marked for a second glance. */
export async function nextItem(view: "pending" | "second_look", source: string | null): Promise<CurationItem | null> {
  const bySource = source ? Prisma.sql`AND "source_name" = ${source}` : Prisma.empty;
  const rows =
    view === "second_look"
      ? await db.$queryRaw<Row[]>`SELECT ${COLUMNS} FROM "admin_curation_item" WHERE "status" = 'second_look' ${bySource} ORDER BY "decided_at", "id" LIMIT 1`
      : await db.$queryRaw<Row[]>`SELECT ${COLUMNS} FROM "admin_curation_item" WHERE "status" = 'pending' ${bySource} ORDER BY "imported_at", "id" LIMIT 1`;
  return rows[0] ? toItem(rows[0]) : null;
}

export type Counts = { byStatus: Record<CurationStatus, number>; sources: string[] };

export async function getCounts(): Promise<Counts> {
  const rows = await db.$queryRaw<{ status: string; source_name: string; items: number }[]>`
    SELECT "status", "source_name", "items" FROM "admin_curation_counts"`;
  const byStatus = Object.fromEntries(CURATION_STATUSES.map((s) => [s, 0])) as Record<CurationStatus, number>;
  for (const row of rows) byStatus[status(row.status)] += row.items;
  return { byStatus, sources: [...new Set(rows.map((row) => row.source_name))].sort() };
}

export type BatchRow = Pick<CurationItem, "id" | "title" | "sourceName" | "license" | "hubName" | "status" | "decidedByHandle" | "decidedAt" | "decisionNote" | "publishError" | "publishedSlug" | "publishedAt">;
export const BATCH_PAGE = 100;

/**
 * One page of a list. Accepted shows the oldest first (the order they are published in, and where a failure that
 * keeps coming back would otherwise be hidden); the rest show the newest first. `page` starts at 1.
 */
export async function listBatch(wanted: CurationStatus, page = 1): Promise<BatchRow[]> {
  const offset = (Math.max(1, Math.floor(page)) - 1) * BATCH_PAGE;
  const columns = Prisma.sql`"id", "title", "source_name", "license", "hub_name", "status", "decided_by_handle", "decided_at", "decision_note",
           "publish_error", "published_slug", "published_at"`;
  const rows =
    wanted === "accepted"
      ? await db.$queryRaw<Row[]>`
          SELECT ${columns} FROM "admin_curation_item" WHERE "status" = 'accepted'
           ORDER BY ("publish_error" IS NOT NULL), "decided_at", "id" LIMIT ${BATCH_PAGE} OFFSET ${offset}`
      : await db.$queryRaw<Row[]>`
          SELECT ${columns} FROM "admin_curation_item" WHERE "status" = ${wanted}
           ORDER BY coalesce("published_at", "decided_at", "imported_at") DESC, "id" LIMIT ${BATCH_PAGE} OFFSET ${offset}`;
  return rows.map((r) => ({
    id: r.id as string, title: r.title as string, sourceName: r.source_name as string, license: r.license as string,
    hubName: (r.hub_name as string | null) ?? null, status: status(r.status), decidedByHandle: (r.decided_by_handle as string | null) ?? null,
    decidedAt: (r.decided_at as Date | null) ?? null, decisionNote: (r.decision_note as string | null) ?? null,
    publishError: (r.publish_error as string | null) ?? null, publishedSlug: (r.published_slug as string | null) ?? null,
    publishedAt: (r.published_at as Date | null) ?? null,
  }));
}

export type HubChoice = { id: string; name: string };
export async function listActiveHubs(): Promise<HubChoice[]> {
  return db.$queryRaw<HubChoice[]>`SELECT "id"::text AS "id", "name"::text AS "name" FROM "hub" WHERE "is_active" ORDER BY "sort_order", "name"`;
}

/** Existing topic tags for the "add an existing tag" dropdown, most used first. */
export async function listTagChoices(): Promise<string[]> {
  const rows = await db.$queryRaw<{ name: string }[]>`
    SELECT "name"::text AS "name" FROM "admin_tag_usage" WHERE "kind" = 'topic'
     ORDER BY "revisions_count" DESC, "name" LIMIT 300`;
  return rows.map((row) => row.name);
}

export type Publisher = { userId: string; handle: string; displayName: string };
export async function listPublishers(): Promise<Publisher[]> {
  const rows = await db.$queryRaw<{ user_id: string; handle: string; display_name: string }[]>`
    SELECT "user_id", "handle", "display_name" FROM "admin_curation_publisher" ORDER BY "handle"`;
  return rows.map((row) => ({ userId: row.user_id, handle: row.handle, displayName: row.display_name }));
}

export type CardEdit = {
  actorId: string;
  itemId: string;
  expected: Date;
  title: string;
  about: string;
  text: string;
  exampleInput: string;
  exampleOutput: string;
  hubId: string;
  language: string;
  bestModel: string;
  usage: string;
  requirements: string;
  limitations: string;
  credit: string;
  tags: CuratedTag[];
  aiTools: CuratedTag[];
  /** When given, the decision is made in the same transaction as the edits, under the same lock. */
  decision?: string;
  note?: string;
};

/** Saves the edits (and the decision, if any) in one transaction; returns the new version time. */
export async function saveEdits(edit: CardEdit): Promise<Date> {
  const rows = await db.$queryRaw<{ updated: Date }[]>`
    SELECT "prompy_curation_edit"(
      ${edit.actorId}, ${edit.itemId}::uuid, ${edit.expected}::timestamptz, ${edit.title}, ${edit.about}, ${edit.text},
      ${edit.exampleInput}, ${edit.exampleOutput}, ${edit.hubId === "" ? null : edit.hubId}::uuid, ${edit.language}, ${edit.bestModel},
      ${edit.usage}, ${edit.requirements}, ${edit.limitations}, ${edit.credit},
      ${JSON.stringify(edit.tags)}::jsonb, ${JSON.stringify(edit.aiTools)}::jsonb,
      ${edit.decision ?? null}, ${edit.note ?? null}
    ) AS "updated"`;
  return rows[0]!.updated;
}

export async function decide(input: { actorId: string; itemId: string; decision: string; note: string; expected: Date }): Promise<void> {
  await db.$executeRaw`SELECT "prompy_curation_decide"(${input.actorId}, ${input.itemId}::uuid, ${input.decision}, ${input.note}, ${input.expected}::timestamptz)`;
}

export async function publishAccepted(input: { actorId: string; ownerId: string; limit: number }): Promise<{ published: number; failed: number }> {
  const rows = await db.$queryRaw<{ result: { published: number; failed: number } }[]>`
    SELECT "prompy_curation_publish"(${input.actorId}, ${input.ownerId}, ${input.limit}::integer) AS "result"`;
  return rows[0]!.result;
}
