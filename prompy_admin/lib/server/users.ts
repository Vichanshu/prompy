import "server-only";

import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";

import { likePattern, USER_PAGE_SIZE, type UserCursor, type UserFilters } from "../users/filters";

/**
 * Reads for the user directory and the user page, only from the admin views
 * (never the user, account or session tables). Search text is a bound
 * parameter with its wildcards escaped; it is never logged.
 */
export type UserRow = {
  userId: string; name: string; email: string; emailVerified: boolean; role: string; banned: boolean; bannedNow: boolean;
  banReason: string | null; banExpires: Date | null; createdAt: Date; handle: string | null; displayName: string | null;
  isOfficial: boolean; followerCount: number; followingCount: number; promptsTotal: number; promptsPublished: number;
  starsGiven: number; ordersPaid: number; activeSessions: number;
};

type OverviewSql = Record<string, unknown>;
const toUser = (r: OverviewSql): UserRow => ({
  userId: r.user_id as string, name: r.name as string, email: r.email as string, emailVerified: r.email_verified as boolean,
  role: r.role as string, banned: r.banned as boolean, bannedNow: r.is_banned_now as boolean, banReason: (r.ban_reason as string | null) ?? null,
  banExpires: (r.ban_expires as Date | null) ?? null, createdAt: r.created_at as Date, handle: (r.handle as string | null) ?? null,
  displayName: (r.display_name as string | null) ?? null, isOfficial: r.is_official as boolean, followerCount: r.follower_count as number,
  followingCount: r.following_count as number, promptsTotal: r.prompts_total as number, promptsPublished: r.prompts_published as number,
  starsGiven: r.stars_given as number, ordersPaid: r.orders_paid as number, activeSessions: r.active_sessions as number,
});

const COLUMNS = Prisma.sql`"user_id", "name", "email", "email_verified", "role", "banned", "ban_reason", "ban_expires", "is_banned_now", "created_at",
  "handle", "display_name", "is_official", "follower_count", "following_count", "prompts_total", "prompts_published", "stars_given", "orders_paid", "active_sessions"`;

export async function listUsers(filters: UserFilters): Promise<{ rows: UserRow[]; next: UserCursor | null }> {
  const where: Prisma.Sql[] = [];
  if (filters.q) {
    const like = likePattern(filters.q);
    where.push(Prisma.sql`("email" ILIKE ${like} ESCAPE '\\' OR "name" ILIKE ${like} ESCAPE '\\' OR "handle"::text ILIKE ${like} ESCAPE '\\' OR "user_id" = ${filters.q})`);
  }
  if (filters.role) where.push(Prisma.sql`${filters.role} = ANY(string_to_array(replace("role", ' ', ''), ','))`);
  if (filters.ban === "now") where.push(Prisma.sql`"is_banned_now"`);
  if (filters.ban === "expired") where.push(Prisma.sql`("banned" AND NOT "is_banned_now")`);
  if (filters.ban === "never") where.push(Prisma.sql`NOT "banned"`);
  if (filters.verified) where.push(filters.verified === "yes" ? Prisma.sql`"email_verified"` : Prisma.sql`NOT "email_verified"`);
  if (filters.method) where.push(Prisma.sql`EXISTS (SELECT 1 FROM "admin_user_login_methods" m WHERE m."user_id" = "admin_user_overview"."user_id" AND m."provider_id" = ${filters.method})`);
  if (filters.published) where.push(Prisma.sql`"prompts_published" > 0`);
  if (filters.from) where.push(Prisma.sql`"created_at" >= ${filters.from}::timestamptz`);
  if (filters.to) where.push(Prisma.sql`"created_at" < ${filters.to}::timestamptz`);
  if (filters.after) where.push(Prisma.sql`("created_at", "user_id") < (${new Date(filters.after.at)}::timestamptz, ${filters.after.id})`);
  const clause = where.length ? Prisma.sql`WHERE ${Prisma.join(where, " AND ")}` : Prisma.empty;

  const rows = await db.$queryRaw<OverviewSql[]>`
    SELECT ${COLUMNS} FROM "admin_user_overview" ${clause}
     ORDER BY "created_at" DESC, "user_id" DESC LIMIT ${USER_PAGE_SIZE + 1}`;
  const page = rows.slice(0, USER_PAGE_SIZE).map(toUser);
  const last = page[page.length - 1];
  return { rows: page, next: rows.length > USER_PAGE_SIZE && last ? { at: last.createdAt.toISOString(), id: last.userId } : null };
}

export async function getUser(userId: string): Promise<UserRow | null> {
  const rows = await db.$queryRaw<OverviewSql[]>`SELECT ${COLUMNS} FROM "admin_user_overview" WHERE "user_id" = ${userId}`;
  return rows[0] ? toUser(rows[0]) : null;
}

/** Records that this admin opened the page (admins only, checked in SQL). Run before the reads. */
export async function recordUserView(actorPrompyUserId: string, userId: string): Promise<void> {
  await db.$executeRaw`SELECT "prompy_admin_audit_user_view"(${actorPrompyUserId}, ${userId})`;
}

export type UserParts = {
  methods: { provider: string; linkedAt: Date; hasPassword: boolean }[];
  sessions: { createdAt: Date; updatedAt: Date; expiresAt: Date; active: boolean; ip: string | null; userAgent: string | null; impersonated: boolean }[];
  followers: { handle: string | null; name: string | null; at: Date }[];
  following: { handle: string | null; name: string | null; at: Date }[];
  prompts: { slug: string; title: string | null; status: string; staffTakedown: boolean; access: string; stars: number; createdAt: Date }[];
  promptCounts: { status: string; count: number }[];
  orders: { orderId: string; promptSlug: string; amountMinor: number; currency: string; status: string; paidAt: Date | null; createdAt: Date; entitlementStatus: string | null; test: boolean }[];
  reportsFiled: number; reportsAgainst: number; activeEntitlements: number;
};

export const LIST_CAP = 50;

export async function getUserParts(userId: string): Promise<UserParts> {
  const [methods, sessions, followers, following, prompts, counts, orders, activity] = await Promise.all([
    db.$queryRaw<{ provider_id: string; linked_at: Date; has_password: boolean }[]>`
      SELECT "provider_id", "linked_at", "has_password" FROM "admin_user_login_methods" WHERE "user_id" = ${userId} ORDER BY "linked_at"`,
    db.$queryRaw<{ created_at: Date; updated_at: Date; expires_at: Date; is_active: boolean; ip_address: string | null; user_agent: string | null; impersonated_by: string | null }[]>`
      SELECT "created_at", "updated_at", "expires_at", "is_active", "ip_address", "user_agent", "impersonated_by"
        FROM "admin_user_sessions" WHERE "user_id" = ${userId} ORDER BY "updated_at" DESC LIMIT 10`,
    db.$queryRaw<{ follower_handle: string | null; follower_name: string | null; created_at: Date }[]>`
      SELECT "follower_handle", "follower_name", "created_at" FROM "admin_user_follows" WHERE "followee_id" = ${userId} ORDER BY "created_at" DESC LIMIT ${LIST_CAP}`,
    db.$queryRaw<{ followee_handle: string | null; followee_name: string | null; created_at: Date }[]>`
      SELECT "followee_handle", "followee_name", "created_at" FROM "admin_user_follows" WHERE "follower_id" = ${userId} ORDER BY "created_at" DESC LIMIT ${LIST_CAP}`,
    db.$queryRaw<{ slug: string; title: string | null; status: string; archived_by_staff: boolean; access: string; star_count: number; created_at: Date }[]>`
      SELECT "slug", "title", "status"::text AS "status", "archived_by_staff", "access"::text AS "access", "star_count", "created_at"
        FROM "admin_prompt_overview" WHERE "owner_id" = ${userId} ORDER BY "created_at" DESC LIMIT 100`,
    db.$queryRaw<{ status: string; archived_by_staff: boolean; n: number }[]>`
      SELECT "status"::text AS "status", "archived_by_staff", count(*)::integer AS "n"
        FROM "admin_prompt_overview" WHERE "owner_id" = ${userId} GROUP BY 1, 2`,
    db.$queryRaw<{ order_id: string; prompt_slug: string; amount_minor: number; currency: string; status: string; paid_at: Date | null; created_at: Date; entitlement_status: string | null; environment: string }[]>`
      SELECT "order_id", "prompt_slug", "amount_minor", "currency", "status"::text AS "status", "paid_at", "created_at", "entitlement_status"::text AS "entitlement_status", "environment"
        FROM "admin_order_overview" WHERE "buyer_id" = ${userId} ORDER BY "created_at" DESC LIMIT ${LIST_CAP}`,
    db.$queryRaw<{ reports_filed: number; reports_against: number; active_entitlements: number }[]>`
      SELECT "reports_filed", "reports_against", "active_entitlements" FROM "admin_user_activity" WHERE "user_id" = ${userId}`,
  ]);
  return {
    methods: methods.map((r) => ({ provider: r.provider_id, linkedAt: r.linked_at, hasPassword: r.has_password })),
    sessions: sessions.map((r) => ({ createdAt: r.created_at, updatedAt: r.updated_at, expiresAt: r.expires_at, active: r.is_active, ip: r.ip_address, userAgent: r.user_agent, impersonated: !!r.impersonated_by })),
    followers: followers.map((r) => ({ handle: r.follower_handle, name: r.follower_name, at: r.created_at })),
    following: following.map((r) => ({ handle: r.followee_handle, name: r.followee_name, at: r.created_at })),
    prompts: prompts.map((r) => ({ slug: r.slug, title: r.title, status: r.status, staffTakedown: r.archived_by_staff, access: r.access, stars: r.star_count, createdAt: r.created_at })),
    promptCounts: counts.map((r) => ({ status: r.archived_by_staff && r.status === "archived" ? "staff_takedown" : r.status, count: r.n })),
    orders: orders.map((r) => ({ orderId: r.order_id, promptSlug: r.prompt_slug, amountMinor: r.amount_minor, currency: r.currency, status: r.status, paidAt: r.paid_at, createdAt: r.created_at, entitlementStatus: r.entitlement_status, test: r.environment !== "live" })),
    reportsFiled: activity[0]?.reports_filed ?? 0, reportsAgainst: activity[0]?.reports_against ?? 0, activeEntitlements: activity[0]?.active_entitlements ?? 0,
  };
}

/** The member actions: one audited database function each, which checks the actor and every rule again in SQL. */
export async function banUser(input: { actorId: string; targetId: string; reason: string; expires: Date | null }): Promise<number> {
  const rows = await db.$queryRaw<{ n: number }[]>`
    SELECT "prompy_admin_ban_user"(${input.actorId}, ${input.targetId}, ${input.reason}, ${input.expires}::timestamptz) AS "n"`;
  return rows[0]?.n ?? 0;
}

/** The version of a person's current ban (null when not banned), carried through the unban confirm page. */
export async function getBanVersion(actorId: string, targetId: string): Promise<string | null> {
  const rows = await db.$queryRaw<{ v: string | null }[]>`SELECT "prompy_admin_ban_version"(${actorId}, ${targetId}) AS "v"`;
  return rows[0]?.v ?? null;
}

/** Unbans only the ban the admin was shown (`banVersion`); a replaced ban is refused as stale. */
export async function unbanUser(input: { actorId: string; targetId: string; note: string | null; banVersion: string }): Promise<void> {
  await db.$executeRaw`SELECT "prompy_admin_unban_bound"(${input.actorId}, ${input.targetId}, ${input.note}, ${input.banVersion})`;
}

export async function signOutUser(input: { actorId: string; targetId: string; reason: string | null }): Promise<number> {
  const rows = await db.$queryRaw<{ n: number }[]>`SELECT "prompy_admin_sign_out_user"(${input.actorId}, ${input.targetId}, ${input.reason}) AS "n"`;
  return rows[0]?.n ?? 0;
}

export async function setOfficial(input: { actorId: string; targetId: string; official: boolean }): Promise<void> {
  await db.$executeRaw`SELECT "prompy_admin_set_official"(${input.actorId}, ${input.targetId}, ${input.official})`;
}
