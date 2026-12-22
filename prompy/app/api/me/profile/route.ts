import { HttpError, privateJson, readJson, withAuth } from "@/lib/server/api";
import {
  BIO_MAX,
  DISPLAY_NAME_MAX,
  getOwnProfile,
  updateOwnProfile,
  type ProfileInput,
} from "@/lib/server/profiles";

const MAX_BODY_BYTES = 10_000;

export const GET = withAuth(async ({ session }) =>
  privateJson({ userId: session.user.id, profile: await getOwnProfile(session.user) }),
);

export const PATCH = withAuth(async ({ request, session }) => {
  const body = await readJson(request, MAX_BODY_BYTES);
  const input = parseProfile(body);
  if (!input) throw new HttpError(400, "Check the profile fields and try again.");
  await getOwnProfile(session.user); // make sure the row exists
  return privateJson({ profile: await updateOwnProfile(session.user.id, input) });
});

/**
 * Accepts exactly { displayName, bio?, handle? }; clients cannot set the
 * official flag or avatar here. Handle rules are checked in updateOwnProfile.
 */
function parseProfile(body: unknown): ProfileInput | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { displayName, bio = "", handle, ...rest } = body as Record<string, unknown>;
  if (Object.keys(rest).length) return null;
  if (typeof displayName !== "string" || typeof bio !== "string") return null;
  if (handle !== undefined && typeof handle !== "string") return null;
  const name = displayName.trim();
  const about = bio.trim();
  if (!name || name.length > DISPLAY_NAME_MAX || about.length > BIO_MAX) return null;
  return handle === undefined ? { displayName: name, bio: about } : { displayName: name, bio: about, handle };
}
