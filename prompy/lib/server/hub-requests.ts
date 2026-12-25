import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import {
  HUB_REQUEST_MESSAGES,
  HUB_REQUEST_OPEN_LIMIT,
  HUB_REQUEST_PER_DAY,
  HUB_REQUEST_WINDOW_SECONDS,
  hubNameKey,
  validateHubRequest,
  type OwnHubRequest,
} from "@/lib/hubs/request-validation";
import { HttpError } from "./http-error";
import { addToAnchoredWindow } from "./rate-limit";

/**
 * Requests for a new hub. A member files one while choosing a hub for a prompt; only the
 * admin website decides. The member id always comes from the session, status is always
 * `open` on creation, and a member reads only their own requests.
 *
 * - Repeats (same name, still waiting) answer 409 before the daily count is touched.
 * - A name that is already a hub is refused with a pointer to the list.
 * - The database repeats the length checks, the repeat key, the exists check and the
 *   limit of 3 open requests, and the messages below map its refusals.
 */

export type FiledHubRequest = { id: string; status: "open"; createdAt: string };

function mapDatabaseError(error: unknown): HttpError | null {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return new HttpError(409, HUB_REQUEST_MESSAGES.alreadyOpen);
  }
  const text = error instanceof Error ? error.message : "";
  if (text.includes("prompy_hub_request_exists")) return new HttpError(409, HUB_REQUEST_MESSAGES.exists);
  if (text.includes("prompy_hub_request_limit")) return new HttpError(429, HUB_REQUEST_MESSAGES.openLimit);
  if (text.includes("hub_request_one_open_idx")) return new HttpError(409, HUB_REQUEST_MESSAGES.alreadyOpen);
  return null;
}

export async function fileHubRequest(userId: string, rawInput: unknown): Promise<FiledHubRequest> {
  const parsed = validateHubRequest(rawInput);
  if (!parsed.ok) throw new HttpError(400, parsed.error);
  const { name, reason } = parsed.data;
  const nameKey = hubNameKey(name);

  // A friendly early answer; the database trigger is the last word. Hub names are compared tidied
  // (one space between words, lower-cased), the way the request's own name is.
  const existing = await db.$queryRaw<{ id: string }[]>`
    SELECT "id"::text AS "id" FROM "hub" WHERE lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))) = ${nameKey} LIMIT 1`;
  if (existing.length > 0) throw new HttpError(409, HUB_REQUEST_MESSAGES.exists);

  try {
    const created = await db.$transaction(async (tx) => {
      const repeat = await tx.hubRequest.findFirst({
        where: { requesterId: userId, nameKey, status: "open" },
        select: { id: true },
      });
      if (repeat) throw new HttpError(409, HUB_REQUEST_MESSAGES.alreadyOpen);

      const window = await addToAnchoredWindow(`hub-requests:user:${userId}`, HUB_REQUEST_WINDOW_SECONDS, 1, tx);
      if (window.count > HUB_REQUEST_PER_DAY) throw new HttpError(429, HUB_REQUEST_MESSAGES.rateLimited);

      return tx.hubRequest.create({
        data: { requesterId: userId, name, nameKey, reason },
        select: { id: true, createdAt: true },
      });
    });
    return { id: created.id, status: "open", createdAt: created.createdAt.toISOString() };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const mapped = mapDatabaseError(error);
    if (mapped) throw mapped;
    throw error;
  }
}

/**
 * The member's own requests. Every waiting one (a member has at most 3), then the latest decided
 * ones by decision time, so an old request decided today still shows its outcome and note.
 * Never anyone else's.
 */
export async function listOwnHubRequests(userId: string, decidedLimit = 10): Promise<OwnHubRequest[]> {
  const select = { id: true, name: true, status: true, resolutionNote: true, createdAt: true } as const;
  const [waiting, decided] = await Promise.all([
    db.hubRequest.findMany({
      where: { requesterId: userId, status: "open" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: HUB_REQUEST_OPEN_LIMIT,
      select,
    }),
    db.hubRequest.findMany({
      where: { requesterId: userId, status: { not: "open" } },
      orderBy: [{ handledAt: "desc" }, { id: "desc" }],
      take: decidedLimit,
      select,
    }),
  ]);
  return [...waiting, ...decided].map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status,
    note: row.status === "open" ? null : row.resolutionNote,
    createdAt: row.createdAt.toISOString(),
  }));
}
