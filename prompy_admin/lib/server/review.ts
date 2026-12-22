import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import { QUEUE_PAGE_SIZE, type Cursor, type QueueFilters } from "../review/queue";

/** Reads for the review queue and review page, and the three decisions. Prompt text is read only through the audited function. */

export type QueueRow = {
  revisionId: string;
  slug: string;
  version: number;
  isUpdate: boolean;
  title: string;
  hubName: string | null;
  tags: string;
  access: string;
  priceMinor: number | null;
  currency: string | null;
  ownerHandle: string | null;
  ownerBanned: boolean;
  submittedAt: Date | null;
  earlierDecisions: number;
};

type QueueSql = {
  revision_id: string; slug: string; version: number; is_update: boolean; title: string; hub_name: string | null;
  tags: string; access: string; price_minor: number | null; currency: string | null; owner_handle: string | null;
  owner_banned: boolean; submitted_at: Date | null; earlier_decisions: number;
};

export async function listQueue(filters: QueueFilters): Promise<{ rows: QueueRow[]; next: Cursor | null }> {
  const where: Prisma.Sql[] = [];
  if (filters.kind === "new") where.push(Prisma.sql`"is_update" = false`);
  if (filters.kind === "update") where.push(Prisma.sql`"is_update" = true`);
  if (filters.access !== "all") where.push(Prisma.sql`"access"::text = ${filters.access}`);
  if (filters.hub) where.push(Prisma.sql`"hub_name" = ${filters.hub}`);
  if (filters.after) where.push(Prisma.sql`("submitted_at", "revision_id") > (${new Date(filters.after.at)}::timestamptz, ${filters.after.id}::uuid)`);
  const clause = where.length ? Prisma.sql`WHERE ${Prisma.join(where, " AND ")}` : Prisma.empty;

  const rows = await db.$queryRaw<QueueSql[]>`
    SELECT "revision_id", "slug", "version", "is_update", "title", "hub_name", "tags", "access"::text AS "access",
           "price_minor", "currency", "owner_handle"::text AS "owner_handle", "owner_banned", "submitted_at", "earlier_decisions"
      FROM "review_queue" ${clause}
     ORDER BY "submitted_at" ASC, "revision_id" ASC
     LIMIT ${QUEUE_PAGE_SIZE + 1}`;

  const page = rows.slice(0, QUEUE_PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    rows: page.map((row) => ({
      revisionId: row.revision_id, slug: row.slug, version: row.version, isUpdate: row.is_update, title: row.title,
      hubName: row.hub_name, tags: row.tags, access: row.access, priceMinor: row.price_minor, currency: row.currency,
      ownerHandle: row.owner_handle, ownerBanned: row.owner_banned, submittedAt: row.submitted_at, earlierDecisions: row.earlier_decisions,
    })),
    next: rows.length > QUEUE_PAGE_SIZE && last?.submitted_at ? { at: last.submitted_at.toISOString(), id: last.revision_id } : null,
  };
}

export async function listHubNames(): Promise<string[]> {
  const rows = await db.$queryRaw<{ name: string }[]>`SELECT "name"::text AS "name" FROM "hub" ORDER BY "name"`;
  return rows.map((row) => row.name);
}

export type Detail = {
  revisionId: string; promptId: string; slug: string; version: number; state: string; isUpdate: boolean;
  liveRevisionId: string | null; promptStatus: string; type: string; title: string; summary: string; hubName: string | null;
  tags: string; language: string; intendedUse: string; requirements: string; usageInstructions: string; limitations: string;
  attribution: string | null; lockedPreview: string | null; bestModel: string | null; placeholders: unknown; contentHash: string | null;
  currentAccess: string; currentPriceMinor: number | null; currentCurrency: string | null;
  access: string; priceMinor: number | null; currency: string | null; priceChanges: boolean;
  ownerId: string; ownerHandle: string | null; ownerDisplayName: string | null; ownerBanned: boolean;
  submittedAt: Date | null;
};

type DetailSql = Record<string, unknown>;

const toDetail = (r: DetailSql): Detail => ({
  revisionId: r.revision_id as string, promptId: r.prompt_id as string, slug: r.slug as string, version: r.version as number,
  state: r.state as string, isUpdate: r.is_update as boolean, liveRevisionId: (r.live_revision_id as string | null) ?? null,
  promptStatus: r.prompt_status as string, type: r.type as string, title: r.title as string, summary: r.summary as string,
  hubName: (r.hub_name as string | null) ?? null, tags: r.tags as string, language: r.language as string,
  intendedUse: r.intended_use as string, requirements: r.requirements as string, usageInstructions: r.usage_instructions as string,
  limitations: r.limitations as string, attribution: (r.attribution as string | null) ?? null,
  lockedPreview: (r.locked_preview as string | null) ?? null, bestModel: (r.best_model as string | null) ?? null,
  placeholders: r.placeholders, contentHash: (r.content_hash as string | null) ?? null,
  currentAccess: r.current_access as string, currentPriceMinor: (r.current_price_minor as number | null) ?? null,
  currentCurrency: (r.current_currency as string | null) ?? null, access: r.access as string,
  priceMinor: (r.price_minor as number | null) ?? null, currency: (r.currency as string | null) ?? null,
  priceChanges: r.price_changes as boolean, ownerId: r.owner_id as string, ownerHandle: (r.owner_handle as string | null) ?? null,
  ownerDisplayName: (r.owner_display_name as string | null) ?? null, ownerBanned: r.owner_banned as boolean,
  submittedAt: (r.submitted_at as Date | null) ?? null,
});

export async function getDetail(revisionId: string): Promise<Detail | null> {
  const rows = await db.$queryRaw<DetailSql[]>`
    SELECT "revision_id", "prompt_id", "slug", "version", "state"::text AS "state", "is_update", "live_revision_id",
           "prompt_status"::text AS "prompt_status", "type"::text AS "type", "title", "summary", "hub_name", "tags", "language",
           "intended_use", "requirements", "usage_instructions", "limitations", "attribution", "locked_preview", "best_model",
           "placeholders", "content_hash", "current_access"::text AS "current_access", "current_price_minor", "current_currency",
           "access"::text AS "access", "price_minor", "currency", "price_changes", "owner_id", "owner_handle", "owner_display_name",
           "owner_banned", "submitted_at"
      FROM "admin_review_detail" WHERE "revision_id" = ${revisionId}::uuid`;
  return rows[0] ? toDetail(rows[0]) : null;
}

/** The slug of the hub with this name, or null. The review page needs it to work out an example's output kind the way the public page does. */
export async function hubSlugOf(name: string | null): Promise<string | null> {
  if (!name) return null;
  const rows = await db.$queryRaw<{ slug: string }[]>`SELECT "slug"::text AS "slug" FROM "hub" WHERE "name" = ${name} LIMIT 2`;
  return rows.length === 1 ? rows[0]!.slug : null;
}

export type Variant = { variantId: string; modelName: string; isRecommended: boolean };
export type Example = {
  exampleId: string; variantId: string | null; sampleInputLabel: string | null; sampleInput: string | null; output: string;
  outputKind: string | null; outputImageUrl: string | null; outputUrl: string | null; modelName: string | null; generatedOn: Date | null;
};
export type Duplicate = { slug: string; title: string; version: number; state: string; status: string; ownerHandle: string | null };
export type Creator = {
  handle: string; displayName: string; isOfficial: boolean; memberSince: Date; publishedPrompts: number; allPrompts: number;
  approvals: number; changesRequested: number; rejections: number;
};
export type HistoryRow = { createdAt: Date; decision: string; version: number; noteToAuthor: string | null; internalNote: string | null };

export async function getReviewContext(detail: Detail) {
  const [variants, examples, duplicates, creators, history] = await Promise.all([
    db.$queryRaw<{ variant_id: string; model_name: string; is_recommended: boolean }[]>`
      SELECT "variant_id", "model_name", "is_recommended" FROM "admin_review_variants"
       WHERE "revision_id" = ${detail.revisionId}::uuid ORDER BY "position", "model_name"`,
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT "example_id", "variant_id", "sample_input_label", "sample_input", "output", "output_kind"::text AS "output_kind",
             "output_image_url", "output_url", "model_name", "generated_on"
        FROM "admin_review_examples" WHERE "revision_id" = ${detail.revisionId}::uuid ORDER BY "position"`,
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT "duplicate_slug", "duplicate_title", "duplicate_version", "duplicate_state"::text AS "duplicate_state",
             "duplicate_status"::text AS "duplicate_status", "duplicate_owner_handle"
        FROM "admin_review_duplicates" WHERE "revision_id" = ${detail.revisionId}::uuid ORDER BY "duplicate_title" LIMIT 5`,
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT "handle", "display_name", "is_official", "member_since", "published_prompts", "all_prompts", "approvals",
             "changes_requested", "rejections"
        FROM "admin_creator_summary" WHERE "owner_id" = ${detail.ownerId}`,
    db.$queryRaw<Record<string, unknown>[]>`
      SELECT "created_at", "decision"::text AS "decision", "version", "note_to_author", "internal_note"
        FROM "review_history" WHERE "prompt_id" = ${detail.promptId}::uuid ORDER BY "created_at" DESC LIMIT 20`,
  ]);
  const c = creators[0];
  return {
    variants: variants.map((v): Variant => ({ variantId: v.variant_id, modelName: v.model_name, isRecommended: v.is_recommended })),
    examples: examples.map((e): Example => ({
      exampleId: e.example_id as string, variantId: (e.variant_id as string | null) ?? null,
      sampleInputLabel: (e.sample_input_label as string | null) ?? null, sampleInput: (e.sample_input as string | null) ?? null,
      output: e.output as string, outputKind: (e.output_kind as string | null) ?? null,
      outputImageUrl: (e.output_image_url as string | null) ?? null, outputUrl: (e.output_url as string | null) ?? null,
      modelName: (e.model_name as string | null) ?? null, generatedOn: (e.generated_on as Date | null) ?? null,
    })),
    duplicates: duplicates.map((d): Duplicate => ({
      slug: d.duplicate_slug as string, title: d.duplicate_title as string, version: d.duplicate_version as number,
      state: d.duplicate_state as string, status: d.duplicate_status as string, ownerHandle: (d.duplicate_owner_handle as string | null) ?? null,
    })),
    creator: c
      ? ({
          handle: c.handle as string, displayName: c.display_name as string, isOfficial: c.is_official as boolean,
          memberSince: c.member_since as Date, publishedPrompts: c.published_prompts as number, allPrompts: c.all_prompts as number,
          approvals: c.approvals as number, changesRequested: c.changes_requested as number, rejections: c.rejections as number,
        } satisfies Creator)
      : null,
    history: history.map((h): HistoryRow => ({
      createdAt: h.created_at as Date, decision: h.decision as string, version: h.version as number,
      noteToAuthor: (h.note_to_author as string | null) ?? null, internalNote: (h.internal_note as string | null) ?? null,
    })),
  };
}

export type BodyPart = { kind: string; variantId: string | null; modelName: string | null; body: string };

/**
 * The prompt text of one version, through the audited function (one statement,
 * so the audit row is committed with the read; see docs/admin-database.md).
 * Callers must have checked the `prompt.read_text` permission.
 */
export async function readBodies(revisionId: string, actorPrompyUserId: string): Promise<BodyPart[]> {
  const rows = await db.$queryRaw<{ kind: string; variant_id: string | null; model_name: string | null; body: string }[]>`
    SELECT "kind", "variant_id", "model_name", "body"
      FROM "prompy_admin_read_revision_body"(${revisionId}::uuid, ${actorPrompyUserId})`;
  return rows.map((row) => ({ kind: row.kind, variantId: row.variant_id, modelName: row.model_name, body: row.body }));
}

/**
 * The three decisions run through the bound database wrappers: `submittedAt` is the
 * submission time the reviewer's page showed, and a version that was withdrawn and
 * submitted again since then is refused as stale.
 */
export async function approveRevision(input: { revisionId: string; reviewerId: string; note: string | null; submittedAt: Date }): Promise<string> {
  const rows = await db.$queryRaw<{ status: string }[]>`
    SELECT "prompy_admin_review_approve"(${input.revisionId}::uuid, ${input.reviewerId}, ${input.note}, ${input.submittedAt}::timestamptz)::text AS "status"`;
  return rows[0]?.status ?? "";
}

export async function requestChanges(input: { revisionId: string; reviewerId: string; note: string; internalNote: string | null; submittedAt: Date }) {
  await db.$executeRaw`SELECT "prompy_admin_review_request_changes"(${input.revisionId}::uuid, ${input.reviewerId}, ${input.note}, ${input.internalNote}, ${input.submittedAt}::timestamptz)`;
}

export async function rejectRevision(input: { revisionId: string; reviewerId: string; note: string; internalNote: string | null; submittedAt: Date }) {
  await db.$executeRaw`SELECT "prompy_admin_review_reject"(${input.revisionId}::uuid, ${input.reviewerId}, ${input.note}, ${input.internalNote}, ${input.submittedAt}::timestamptz)`;
}
