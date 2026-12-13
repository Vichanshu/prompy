import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { avatarView, type AvatarView } from "@/lib/profiles/avatar";
import { checkHandle, HANDLE_COOLDOWN_DAYS, nextHandleChangeAt } from "@/lib/profiles/handle";
import { cloudinaryCloudName, cloudinaryEnabled } from "./cloudinary";
import { HttpError } from "./http-error";

export type OwnProfile = {
  handle: string;
  displayName: string;
  bio: string;
  official: boolean;
  avatar: AvatarView;
  /** ISO time when the username can change again, or null when it can now. */
  handleLockedUntil: string | null;
  /** False until the Cloudinary variables are set. */
  uploadEnabled: boolean;
};

const select = {
  handle: true,
  displayName: true,
  bio: true,
  isOfficial: true,
  avatarSeed: true,
  avatarKey: true,
  avatarVersion: true,
  handleChangedAt: true,
} satisfies Prisma.ProfileSelect;

type Row = Prisma.ProfileGetPayload<{ select: typeof select }>;

const toProfile = (row: Row): OwnProfile => ({
  handle: row.handle,
  displayName: row.displayName,
  bio: row.bio ?? "",
  official: row.isOfficial,
  avatar: avatarView(row, cloudinaryCloudName()),
  handleLockedUntil: nextHandleChangeAt(row.handleChangedAt)?.toISOString() ?? null,
  uploadEnabled: cloudinaryEnabled(),
});

export const DISPLAY_NAME_MAX = 60;
export const BIO_MAX = 280;

/** Handle base from a display name: lowercase letters, digits and underscores. */
export function handleBase(name: string) {
  const base = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20)
    .replace(/_+$/g, "");
  return base.length >= 2 ? base : "creator";
}

const cleanName = (name: string) =>
  name.trim().slice(0, DISPLAY_NAME_MAX) || "Prompy creator";

export const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

/**
 * Creates the public creator profile for an account if it does not exist.
 * The handle never includes the email address. The database gives the new
 * row its own random avatar seed, so the generated avatar is fixed from the
 * start. Idempotent.
 */
export async function ensureProfile(user: { id: string; name: string }) {
  const displayName = cleanName(user.name);
  for (let attempt = 0; attempt < 4; attempt++) {
    const handle = `${handleBase(displayName)}_${randomBytes(3).toString("hex")}`;
    try {
      await db.profile.upsert({
        where: { userId: user.id },
        create: { userId: user.id, handle, displayName },
        update: {},
      });
      return;
    } catch (error) {
      // Retry only when the random handle collided with another profile.
      if (isUniqueViolation(error)) continue;
      throw error;
    }
  }
  throw new Error("Could not allocate a unique profile handle.");
}

export async function getOwnProfile(user: { id: string; name: string }): Promise<OwnProfile> {
  let row = await db.profile.findUnique({ where: { userId: user.id }, select });
  if (!row) {
    await ensureProfile(user);
    row = await db.profile.findUniqueOrThrow({ where: { userId: user.id }, select });
  }
  return toProfile(row);
}

export type ProfileInput = { displayName: string; bio: string; handle?: string };

/**
 * Owners may edit only presentational fields and their handle, never the
 * official flag. A handle change is checked again here, and the cooldown sits
 * in the UPDATE's WHERE clause so two parallel requests cannot both pass.
 * The unique index (case-insensitive) decides who gets a contested handle.
 */
export async function updateOwnProfile(userId: string, input: ProfileInput): Promise<OwnProfile> {
  const current = await db.profile.findUniqueOrThrow({
    where: { userId },
    select: { handle: true, isOfficial: true },
  });

  let handle: string | null = null;
  if (input.handle !== undefined) {
    const check = checkHandle(input.handle, { official: current.isOfficial });
    if (!check.ok) throw new HttpError(400, check.reason);
    if (check.handle !== current.handle.toLowerCase()) handle = check.handle;
  }

  try {
    const row = await db.$transaction(async (tx) => {
      if (handle) {
        const now = new Date();
        const cutoff = new Date(now.getTime() - HANDLE_COOLDOWN_DAYS * 86_400_000);
        const changed = await tx.profile.updateMany({
          where: {
            userId,
            OR: [{ handleChangedAt: null }, { handleChangedAt: { lte: cutoff } }],
          },
          data: { handle, handleChangedAt: now },
        });
        if (changed.count === 0) {
          throw new HttpError(
            409,
            `You can change your username once every ${HANDLE_COOLDOWN_DAYS} days.`,
          );
        }
      }
      return tx.profile.update({
        where: { userId },
        data: { displayName: input.displayName, bio: input.bio || null },
        select,
      });
    });
    return toProfile(row);
  } catch (error) {
    if (isUniqueViolation(error)) throw new HttpError(409, "That username is taken.");
    throw error;
  }
}
