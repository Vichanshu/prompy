import { HttpError, privateJson, readJson, withAuth } from "@/lib/server/api";
import { chooseAvatarSeed } from "@/lib/server/avatars";
import { generatedAvatarSrc } from "@/lib/profiles/avatar";
import { avatarSeedChoices } from "@/lib/server/voxel-avatar";

/** GET /api/me/avatar/seed: six fresh generated avatars to pick from. */
export const GET = withAuth(async () =>
  privateJson({
    choices: avatarSeedChoices().map((seed) => ({ seed, src: generatedAvatarSrc(seed) })),
  }),
);

/** PUT /api/me/avatar/seed { seed }: make the picked generated avatar the profile's. */
export const PUT = withAuth(async ({ request, session }) => {
  const body = await readJson(request, 1_000);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Pick one of the avatars shown.");
  }
  const { seed, ...rest } = body as Record<string, unknown>;
  if (Object.keys(rest).length) throw new HttpError(400, "Pick one of the avatars shown.");
  return privateJson({ profile: await chooseAvatarSeed(session.user, seed) });
});
