import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CollectionTiles } from "@/components/profile/collection-tiles";
import { ProfileHeader } from "@/components/profile/profile-header";
import { TopPerforming } from "@/components/profile/top-performing";
import { getSession } from "@/lib/auth/session";
import { getPublicProfile, listTopPerforming } from "@/lib/server/public-profiles";

// Per viewer (follow state, owner actions): never cached across people.
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params;
  const session = await getSession();
  const profile = await getPublicProfile(handle, session?.user.id ?? null);
  return { title: profile ? `${profile.displayName} (@${profile.handle})` : "Profile not found" };
}

export default async function CreatorPage({ params }: Props) {
  const { handle } = await params;
  const session = await getSession();
  const profile = await getPublicProfile(handle, session?.user.id ?? null);
  if (!profile) notFound();
  const top = await listTopPerforming(profile.userId);
  return (
    <main className="site-shell standard-page profile-page">
      <ProfileHeader profile={profile} />
      <CollectionTiles handle={profile.handle} counts={profile.stats.byKind} isOwner={profile.viewer.isOwner} />
      <TopPerforming lists={top} />
    </main>
  );
}
