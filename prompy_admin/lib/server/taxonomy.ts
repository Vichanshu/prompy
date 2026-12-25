import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import { ActionError } from "./action-core";
import { TAXONOMY_ERRORS } from "../taxonomy/rules";
import { likePattern } from "../users/filters";

/**
 * Reads for the hubs and tags pages (from the usage views) and the audited
 * changes (four database functions, which check the actor, lock the row, refuse a
 * stale change and write the audit entry). The admin role has no write grant on
 * `hub` or `tag`.
 */
export type HubRow = {
  hubId: string; slug: string; name: string; description: string; imageKey: string | null; sortOrder: number; isActive: boolean;
  updatedAt: Date; revisions: number; publishedPrompts: number;
};
type HubSql = { hub_id: string; slug: string; name: string; description: string; image_key: string | null; sort_order: number; is_active: boolean; updated_at: Date; revisions_count: number; published_prompts_count: number };
const toHub = (r: HubSql): HubRow => ({
  hubId: r.hub_id, slug: r.slug, name: r.name, description: r.description, imageKey: r.image_key, sortOrder: r.sort_order, isActive: r.is_active,
  updatedAt: r.updated_at, revisions: r.revisions_count, publishedPrompts: r.published_prompts_count,
});
const HUB_COLUMNS = Prisma.sql`"hub_id", "slug", "name", "description", "image_key", "sort_order", "is_active", "updated_at", "revisions_count", "published_prompts_count"`;

export async function listHubs(): Promise<HubRow[]> {
  const rows = await db.$queryRaw<HubSql[]>`SELECT ${HUB_COLUMNS} FROM "admin_hub_usage" ORDER BY "sort_order", "name"`;
  return rows.map(toHub);
}
export async function getHub(hubId: string): Promise<HubRow | null> {
  const rows = await db.$queryRaw<HubSql[]>`SELECT ${HUB_COLUMNS} FROM "admin_hub_usage" WHERE "hub_id" = ${hubId}::uuid`;
  return rows[0] ? toHub(rows[0]) : null;
}

export type TagRow = { tagId: string; slug: string; name: string; kind: string; createdAt: Date; revisions: number; publishedPrompts: number };
type TagSql = { tag_id: string; slug: string; name: string; kind: string; created_at: Date; revisions_count: number; published_prompts_count: number };
const toTag = (r: TagSql): TagRow => ({ tagId: r.tag_id, slug: r.slug, name: r.name, kind: r.kind, createdAt: r.created_at, revisions: r.revisions_count, publishedPrompts: r.published_prompts_count });

export const TAG_PAGE_SIZE = 50;
export type TagCursor = { name: string; id: string };

export async function listTags(filters: { q: string | null; unused: boolean; kind: string | null; after: TagCursor | null }): Promise<{ rows: TagRow[]; next: TagCursor | null }> {
  const where: Prisma.Sql[] = [];
  if (filters.q) {
    const like = likePattern(filters.q);
    where.push(Prisma.sql`("name" ILIKE ${like} ESCAPE '\\' OR "slug" ILIKE ${like} ESCAPE '\\')`);
  }
  if (filters.unused) where.push(Prisma.sql`"revisions_count" = 0`);
  if (filters.kind) where.push(Prisma.sql`"kind" = ${filters.kind}`);
  if (filters.after) where.push(Prisma.sql`(lower("name"), "tag_id") > (${filters.after.name.toLowerCase()}, ${filters.after.id}::uuid)`);
  const clause = where.length ? Prisma.sql`WHERE ${Prisma.join(where, " AND ")}` : Prisma.empty;
  const rows = await db.$queryRaw<TagSql[]>`
    SELECT "tag_id", "slug", "name", "kind", "created_at", "revisions_count", "published_prompts_count"
      FROM "admin_tag_usage" ${clause} ORDER BY lower("name"), "tag_id" LIMIT ${TAG_PAGE_SIZE + 1}`;
  const page = rows.slice(0, TAG_PAGE_SIZE).map(toTag);
  const last = page[page.length - 1];
  return { rows: page, next: rows.length > TAG_PAGE_SIZE && last ? { name: last.name, id: last.tagId } : null };
}
export async function getTag(tagId: string): Promise<TagRow | null> {
  const rows = await db.$queryRaw<TagSql[]>`
    SELECT "tag_id", "slug", "name", "kind", "created_at", "revisions_count", "published_prompts_count" FROM "admin_tag_usage" WHERE "tag_id" = ${tagId}::uuid`;
  return rows[0] ? toTag(rows[0]) : null;
}

/** `prompy_admin_not_found` is shared with other pages; here it means the hub or tag is gone. */
async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && error.message.includes("prompy_admin_not_found")) throw new ActionError("taxonomy_not_found", TAXONOMY_ERRORS.taxonomy_not_found);
    throw error;
  }
}

export type HubInput = { name: string; description: string; imageKey: string; sortOrder: number; active: boolean };

export async function createHub(actorId: string, slug: string, input: HubInput): Promise<string> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "prompy_admin_hub_upsert"(${actorId}, NULL::uuid, ${slug}, ${input.name}, ${input.description}, ${input.imageKey}, ${input.sortOrder}::integer, ${input.active}, NULL::timestamptz)::text AS "id"`;
  return rows[0].id;
}
export const updateHub = (actorId: string, hubId: string, expected: Date, input: HubInput) =>
  guarded(async () => {
    await db.$executeRaw`
      SELECT "prompy_admin_hub_upsert"(${actorId}, ${hubId}::uuid, NULL::text, ${input.name}, ${input.description}, ${input.imageKey}, ${input.sortOrder}::integer, ${input.active}, ${expected}::timestamptz)`;
  });
export const deleteHub = (actorId: string, hubId: string, expected: Date) =>
  guarded(async () => void (await db.$executeRaw`SELECT "prompy_admin_hub_delete"(${actorId}, ${hubId}::uuid, ${expected}::timestamptz)`));
export const renameTag = (actorId: string, tagId: string, name: string, expected: string) =>
  guarded(async () => void (await db.$executeRaw`SELECT "prompy_admin_tag_rename"(${actorId}, ${tagId}::uuid, ${name}, ${expected})`));
export const deleteTag = (actorId: string, tagId: string, expected: string) =>
  guarded(async () => void (await db.$executeRaw`SELECT "prompy_admin_tag_delete"(${actorId}, ${tagId}::uuid, ${expected})`));

export type HubRequestRow = {
  requestId: string; name: string; reason: string; status: string; requesterHandle: string | null; createdAt: Date; handledAt: Date | null;
  updatedAt: Date; resolutionNote: string | null; handledByHandle: string | null; sameNameOpen: number; hubExists: boolean;
};
type HubRequestSql = {
  request_id: string; name: string; reason: string; status: string; requester_handle: string | null; created_at: Date; handled_at: Date | null;
  updated_at: Date; resolution_note: string | null; handled_by_handle: string | null; same_name_open: number; hub_exists: boolean;
};
const toHubRequest = (r: HubRequestSql): HubRequestRow => ({
  requestId: r.request_id, name: r.name, reason: r.reason, status: r.status, requesterHandle: r.requester_handle, createdAt: r.created_at,
  handledAt: r.handled_at, updatedAt: r.updated_at, resolutionNote: r.resolution_note, handledByHandle: r.handled_by_handle,
  sameNameOpen: r.same_name_open, hubExists: r.hub_exists,
});

export const HUB_REQUEST_PAGE_SIZE = 50;

/** Waiting requests first (oldest first, so none is forgotten), then the latest decided ones. */
export async function listHubRequests(): Promise<{ open: HubRequestRow[]; openTotal: number; decided: HubRequestRow[] }> {
  const columns = Prisma.sql`"request_id", "name", "reason", "status", "requester_handle", "created_at", "handled_at", "updated_at", "resolution_note", "handled_by_handle", "same_name_open", "hub_exists"`;
  const [open, decided, total] = await Promise.all([
    db.$queryRaw<HubRequestSql[]>`SELECT ${columns} FROM "admin_hub_request_queue" WHERE "status" = 'open' ORDER BY "created_at", "request_id" LIMIT ${HUB_REQUEST_PAGE_SIZE}`,
    db.$queryRaw<HubRequestSql[]>`SELECT ${columns} FROM "admin_hub_request_queue" WHERE "status" <> 'open' ORDER BY "handled_at" DESC, "request_id" DESC LIMIT 10`,
    db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM "admin_hub_request_queue" WHERE "status" = 'open'`,
  ]);
  return { open: open.map(toHubRequest), openTotal: total[0]?.n ?? open.length, decided: decided.map(toHubRequest) };
}

export const resolveHubRequest = (actorId: string, requestId: string, decision: "accepted" | "declined", note: string, expected: Date) =>
  guarded(async () => void (await db.$executeRaw`SELECT "prompy_admin_resolve_hub_request"(${actorId}, ${requestId}::uuid, ${decision}, ${note}, ${expected}::timestamptz)`));
