import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CollectionTiles } from "@/components/profile/collection-tiles";
import { OwnerBanner } from "@/components/profile/owner-banner";
import { ProfileHeader } from "@/components/profile/profile-header";
import { TopPerforming } from "@/components/profile/top-performing";
import { getViewerId } from "@/lib/auth/session";
import { profileView } from "@/lib/profiles/links";
import { getPublicProfile, listTopPerforming } from "@/lib/server/public-profiles";
import { listsWithViewerStars } from "@/lib/server/stars";
import { TrackView } from "@/components/analytics/track-page";
import { clip } from "@/lib/prompt-detail/metadata";
import { pageMetadata } from "@/lib/seo/metadata";

// Per viewer (follow state, owner actions): never cached across people.
export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ handle: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle } = await params;
  // An unverified account counts as a guest here, as on every public page.
  const profile = await getPublicProfile(handle, await getViewerId());
  if (!profile) return { title: "Profile not found", robots: { index: false, follow: false } };
  return pageMetadata({
    title: `${profile.displayName} (@${profile.handle}) · prompts on Prompy`,
    description: clip(profile.bio || `Prompts and skills by ${profile.displayName} on Prompy, with example output for each.`, 155),
    path: `/creator/${profile.handle}`,
  });
}

export default async function CreatorPage({ params, searchParams }: Props) {
  const [{ handle }, query] = await Promise.all([params, searchParams]);
  const viewerId = await getViewerId();
  const loaded = await getPublicProfile(handle, viewerId);
  if (!loaded) notFound();
  // Everything on this page is public except the owner's own actions, which
  // the owner can switch off to preview what visitors see.
  const view = profileView(loaded.viewer.isOwner, query.view);
  const profile = view.previewing
    ? { ...loaded, viewer: { isOwner: false, following: false, signedIn: false } }
    : loaded;
  // A visitor preview shows no personal state, the owner's own stars included.
  const starViewer = view.previewing ? null : viewerId;
  const top = await listsWithViewerStars(await listTopPerforming(profile.userId), starViewer);
  return (
    <>
      <TrackView />
      <main className="site-shell standard-page profile-page">
        {loaded.viewer.isOwner && <OwnerBanner handle={profile.handle} previewing={view.previewing} />}
        <ProfileHeader profile={profile} />
        <CollectionTiles
          handle={profile.handle}
          counts={profile.stats.byKind}
          isOwner={view.isOwner}
          preview={view.previewing}
        />
        <TopPerforming lists={top} />
      </main>
    </>
  );
}
