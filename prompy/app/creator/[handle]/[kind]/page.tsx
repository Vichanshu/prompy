import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { CollectionList, CollectionTabs } from "@/components/profile/collection-view";
import { getViewerId } from "@/lib/auth/session";
import { OwnerBanner } from "@/components/profile/owner-banner";
import { creatorHref, previewHref, profileView } from "@/lib/profiles/links";
import { KIND_LABEL, parseKind, parseTab, tabsFor, TAB_LABEL } from "@/lib/profiles/tabs";
import { getPublicProfile, listCollection } from "@/lib/server/public-profiles";
import { pageWithViewerStars } from "@/lib/server/stars";
import { TrackView } from "@/components/analytics/track-page";

// Owner-only tabs depend on the signed-in viewer: never cached across people.
export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ handle: string; kind: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { handle, kind } = await params;
  const label = parseKind(kind);
  return { title: label ? `${KIND_LABEL[label].title} by @${handle.toLowerCase()}` : "Not found" };
}

export default async function CollectionPage({ params, searchParams }: Props) {
  const [{ handle, kind: rawKind }, query] = await Promise.all([params, searchParams]);
  const kind = parseKind(rawKind);
  const tab = parseTab(query.tab);
  if (!kind || !tab) notFound();

  // An unverified account counts as a guest, so it cannot open owner-only tabs.
  const viewerId = await getViewerId();
  const profile = await getPublicProfile(handle, viewerId);
  if (!profile) notFound();

  // The owner's visitor preview drops owner access entirely: the list is read
  // as if nobody were signed in, so it can only show public items.
  const view = profileView(profile.viewer.isOwner, query.view);
  const isOwner = view.isOwner;
  // listCollection refuses owner-only tabs for anyone else (null): same 404
  // as a missing page, so the URL reveals nothing.
  const listed = await listCollection(profile.userId, view.previewing ? null : viewerId, kind, tab, query.cursor);
  if (!listed) notFound();
  // A visitor preview shows no personal state, the owner's own stars included.
  const page = await pageWithViewerStars(listed, view.previewing ? null : viewerId);

  const label = KIND_LABEL[kind];
  return (
    <>
      <TrackView />
      <main className="site-shell standard-page profile-page">
        {profile.viewer.isOwner && <OwnerBanner handle={profile.handle} previewing={view.previewing} />}
        <Link
          href={view.previewing ? previewHref(profile.handle) : creatorHref(profile.handle)}
          className="text-link back-to-profile"
        >
          <ArrowLeft size={15} aria-hidden="true" /> {profile.displayName}
        </Link>
        <div className="page-heading compact">
          <span className="eyebrow">
            @{profile.handle} · {TAB_LABEL[tab].toUpperCase()}
          </span>
          <h1>
            {label.title}
            <em>.</em>
          </h1>
          {isOwner && tab !== "public" && <p>Only you can see this tab.</p>}
        </div>
        <CollectionTabs handle={profile.handle} kind={kind} tabs={tabsFor(isOwner)} active={tab} />
        <CollectionList page={page} handle={profile.handle} kind={kind} tab={tab} isOwner={isOwner} preview={view.previewing} />
      </main>
    </>
  );
}
