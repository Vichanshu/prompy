import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { isValidSeed, sniffImage } from "@/lib/profiles/avatar";
import { cloudinaryEnabled, deleteAvatarImage, uploadAvatarImage } from "./cloudinary";
import { HttpError } from "./http-error";
import { getOwnProfile, type OwnProfile } from "./profiles";

type Owner = { id: string; name: string };

/** A folder name for the user that is always safe in a Cloudinary public id. */
const userSegment = (userId: string) =>
  /^[A-Za-z0-9_-]{1,64}$/.test(userId)
    ? userId
    : createHash("sha256").update(userId).digest("hex").slice(0, 32);

/**
 * Swaps the stored avatar only if it is still `previousKey` (compare-and-set),
 * so two tabs racing cannot leave an orphaned photo. Returns false on a lost race.
 */
async function swapAvatar(
  userId: string,
  previousKey: string | null,
  data: { avatarKey: string | null; avatarVersion: number | null; avatarSeed?: string },
) {
  const result = await db.profile.updateMany({ where: { userId, avatarKey: previousKey }, data });
  if (result.count === 0) return false;
  if (previousKey && previousKey !== data.avatarKey) await deleteAvatarImage(previousKey);
  return true;
}

async function currentKey(owner: Owner) {
  await getOwnProfile(owner); // make sure the row exists
  const row = await db.profile.findUniqueOrThrow({
    where: { userId: owner.id },
    select: { avatarKey: true },
  });
  return row.avatarKey;
}

const RACE_MESSAGE = "Your avatar changed in another tab. Reload and try again.";

/** Checks the bytes, uploads them to Cloudinary and makes them the avatar. */
export async function uploadOwnAvatar(owner: Owner, bytes: Uint8Array): Promise<OwnProfile> {
  if (!cloudinaryEnabled()) throw new HttpError(503, "Photo upload is not available yet.");
  const format = sniffImage(bytes);
  if (!format) throw new HttpError(415, "Upload a PNG, JPEG or WebP image.");

  const previous = await currentKey(owner);
  const publicId = `prompy/avatars/${userSegment(owner.id)}/${randomBytes(16).toString("base64url")}`;
  let uploaded;
  try {
    uploaded = await uploadAvatarImage(bytes, format, publicId);
  } catch (error) {
    console.error("[prompy] avatar upload failed:", error instanceof Error ? error.message : error);
    throw new HttpError(502, "The photo could not be uploaded. Try again.");
  }

  const saved = await swapAvatar(owner.id, previous, {
    avatarKey: uploaded.publicId,
    avatarVersion: uploaded.version,
  }).catch(async (error: unknown) => {
    await deleteAvatarImage(uploaded.publicId);
    throw error;
  });
  if (!saved) {
    await deleteAvatarImage(uploaded.publicId);
    throw new HttpError(409, RACE_MESSAGE);
  }
  return getOwnProfile(owner);
}

/** Switches to a generated avatar with a new seed the owner picked. */
export async function chooseAvatarSeed(owner: Owner, seed: unknown): Promise<OwnProfile> {
  if (!isValidSeed(seed)) throw new HttpError(400, "Pick one of the avatars shown.");
  const previous = await currentKey(owner);
  const saved = await swapAvatar(owner.id, previous, { avatarSeed: seed, avatarKey: null, avatarVersion: null });
  if (!saved) throw new HttpError(409, RACE_MESSAGE);
  return getOwnProfile(owner);
}

/** Removes the uploaded photo and shows the stored generated avatar again. */
export async function resetOwnAvatar(owner: Owner): Promise<OwnProfile> {
  const previous = await currentKey(owner);
  if (previous) {
    const saved = await swapAvatar(owner.id, previous, { avatarKey: null, avatarVersion: null });
    if (!saved) throw new HttpError(409, RACE_MESSAGE);
  }
  return getOwnProfile(owner);
}
