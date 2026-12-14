import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { PromptCard } from "@/components/prompt-card";
import { EmptyState } from "@/components/ui/empty-state";
import { sectionHref, type DashboardSection } from "@/lib/dashboard/sections";
import type { CollectionPage } from "@/lib/server/public-profiles";

/** Starred or purchased items as catalog cards, with previous and next pages. */
export function CardList({
  section,
  page,
  empty,
}: {
  section: Extract<DashboardSection, "starred" | "purchases">;
  page: CollectionPage;
  empty: { title: string; description: string };
}) {
  if (page.stale) {
    return (
      <p className="profile-empty">
        This page is empty because the list changed.{" "}
        <Link href={sectionHref(section)} className="inline-link">
          Back to the first page
        </Link>
      </p>
    );
  }
  if (!page.entries.length) return <EmptyState {...empty} href="/explore" action="Explore prompts" />;
  return (
    <>
      <div
        className="prompt-grid dashboard-grid"
        // Focus lands here when an unstarred card leaves the list.
        {...(section === "starred" ? { "data-star-list": true, tabIndex: -1 } : {})}
      >
        {page.entries.map((entry) => (entry.kind === "card" ? <PromptCard key={entry.card.id} prompt={entry.card} refreshOnStar={section === "starred"} /> : null))}
      </div>
      {(page.prev || page.next) && (
        <nav className="pager" aria-label="Pages">
          {page.prev ? (
            <Link href={sectionHref(section, page.prev)} className="button button-outline" rel="prev">
              <ArrowLeft size={16} aria-hidden="true" /> Previous
            </Link>
          ) : (
            <span />
          )}
          {page.next && (
            <Link href={sectionHref(section, page.next)} className="button button-outline" rel="next">
              Next <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
