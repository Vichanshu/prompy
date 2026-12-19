import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CardList } from "@/components/dashboard/card-list";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { FeatureNotice } from "@/components/dashboard/feature-notice";
import { LibraryList } from "@/components/library/library-list";
import { requireSession } from "@/lib/auth/session";
import { FEATURE_LIVE, isOwnWorkSection, parseSection, SECTION_LABEL, sectionHref } from "@/lib/dashboard/sections";
import { LIBRARY_PAGE_SIZE, decodeCursor } from "@/lib/library/query";
import { getDashboardFrame, listOwnPurchases, listOwnStarred } from "@/lib/server/dashboard";
import { listLibrary } from "@/lib/server/library";
import { pageWithViewerStars } from "@/lib/server/stars";
import { TrackView } from "@/components/analytics/track-page";

// One person's own data: never cached or shared.
export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const section = parseSection((await params).section);
  return { title: section ? `${SECTION_LABEL[section]} · Your dashboard` : "Not found" };
}

export default async function DashboardSectionPage({ params, searchParams }: Props) {
  const [{ section: raw }, query] = await Promise.all([params, searchParams]);
  const section = parseSection(raw);
  if (!section) notFound();
  // The user always comes from the session; nothing in the URL names a user.
  const session = await requireSession(sectionHref(section));
  const userId = session.user.id;
  const frame = await getDashboardFrame(session.user);

  if (isOwnWorkSection(section)) {
    // A repeated, mangled or foreign cursor opens the first page and says so.
    const decoded = Array.isArray(query.cursor) ? null : decodeCursor(query.cursor);
    const cursor = decoded ?? null;
    const page = await listLibrary(userId, section, LIBRARY_PAGE_SIZE, cursor);
    return (
      <>
        <TrackView />
        <DashboardShell frame={frame} active={section}>
          <LibraryList scope={section} page={page} paged={cursor !== null} stale={decoded === null} />
        </DashboardShell>
      </>
    );
  }

  const cursor = Array.isArray(query.cursor) ? undefined : query.cursor;
  const starred = section === "starred";
  const page = await pageWithViewerStars(
    starred ? await listOwnStarred(userId, cursor) : await listOwnPurchases(userId, cursor),
    userId,
  );
  const live = starred ? FEATURE_LIVE.starring : FEATURE_LIVE.purchases;

  return (
    <>
      <TrackView />
      <DashboardShell frame={frame} active={section}>
        <section className="library-content" aria-labelledby="library-heading">
          <div className="library-content-top">
            <div>
              <span className="eyebrow">{starred ? "STARRED" : "PURCHASES"}</span>
              <h2 id="library-heading" tabIndex={-1}>
                {starred ? "Prompts you starred" : "Prompts you own"}
              </h2>
              <p className="library-note">
                {starred
                  ? "Prompts, skills and workflows you starred, newest first. Only items that are still public are shown."
                  : "Paid prompts, skills and workflows you bought, newest first. Purchases include later updates."}
              </p>
            </div>
          </div>
          {!live && (
            <FeatureNotice>
              {starred
                ? "Starring is not connected to your account yet. Once it is, everything you star will be listed here."
                : "Buying prompts is not available yet. Once it is, everything you buy will be listed here."}
            </FeatureNotice>
          )}
          <div id="library-results" tabIndex={-1}>
            <CardList
              section={section}
              page={page}
              empty={
                starred
                  ? { title: "No starred prompts yet", description: "Public prompts you star will show up here." }
                  : { title: "No purchases yet", description: "Paid prompts you buy will show up here." }
              }
            />
          </div>
        </section>
      </DashboardShell>
    </>
  );
}
