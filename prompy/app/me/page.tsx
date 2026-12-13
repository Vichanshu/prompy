import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { creatorHref } from "@/lib/profiles/links";
import { getOwnProfile } from "@/lib/server/profiles";

export const dynamic = "force-dynamic";

/** /me: the signed-in user's own public profile (the header links here). */
export default async function MyProfile() {
  const session = await requireSession("/me");
  const profile = await getOwnProfile(session.user);
  redirect(creatorHref(profile.handle));
}
