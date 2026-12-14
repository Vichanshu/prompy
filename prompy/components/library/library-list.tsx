import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { sectionHref } from "@/lib/dashboard/sections";
import type { LibraryPage, LibraryScope } from "@/lib/library/types";
import { LibraryRow } from "./library-row";

const HEADING: Record<LibraryScope, { eyebrow: string; title: string; note: string }> = {
  private: {
    eyebrow: "PRIVATE",
    title: "Only in your space",
    note: "Only you can open these. Mark one ready when you want to publish it.",
  },
  drafts: {
    eyebrow: "DRAFTS",
    title: "On the way to publishing",
    note: "Ready to publish, in review, or sent back with changes. Nobody else can see these until they are published.",
  },
  published: {
    eyebrow: "PUBLISHED",
    title: "Your public work",
    note: "Live in the catalog and on your profile. Archived items are no longer listed.",
  },
};

const EMPTY: Record<LibraryScope, { title: string; description: string }> = {
  private: {
    title: "A place for your own prompts",
    description: "Create a prompt and it stays private to you until you decide otherwise.",
  },
  drafts: {
    title: "No drafts on the way yet",
    description: "Open a private prompt and choose Mark ready to publish once it has a description, text and a hub.",
  },
  published: {
    title: "Nothing published yet",
    description: "Prompts you publish will appear here once review is available.",
  },
};

/** One of the owner's three lists, with forward paging by cursor. */
export function LibraryList({
  scope,
  page,
  paged,
  stale,
}: {
  scope: LibraryScope;
  page: LibraryPage;
  /** True when this is not the first page. */
  paged: boolean;
  /** True when the URL had a cursor this list could not use. */
  stale: boolean;
}) {
  const heading = HEADING[scope];
  return (
    <section className="library-content" aria-labelledby="library-heading">
      <div className="library-content-top">
        <div>
          <span className="eyebrow">{heading.eyebrow}</span>
          <h2 id="library-heading" tabIndex={-1}>
            {heading.title}
          </h2>
          <p className="library-note">{heading.note}</p>
        </div>
        {scope === "private" && (
          <Link href="/create" className="text-link">
            Create private prompt <ArrowRight size={16} aria-hidden="true" />
          </Link>
        )}
      </div>
      {stale && (
        <p className="library-alert" role="status">
          That page link was out of date, so this is the first page.
        </p>
      )}
      <div id="library-results" tabIndex={-1}>
        {page.items.length ? (
          <ul className="local-list">
            {page.items.map((item) => (
              <LibraryRow key={item.id} item={item} />
            ))}
          </ul>
        ) : paged ? (
          <p className="profile-empty">
            Nothing more here: the list changed since the last page.{" "}
            <Link href={sectionHref(scope)} className="inline-link">
              Back to the first page
            </Link>
          </p>
        ) : (
          <EmptyState {...EMPTY[scope]} href="/create" action="Create a prompt" />
        )}
      </div>
      {(paged || page.nextCursor) && (
        <nav className="library-pager" aria-label="More prompts">
          {paged ? (
            <Link href={sectionHref(scope)} className="text-link">
              Back to newest
            </Link>
          ) : (
            <span />
          )}
          {page.nextCursor && (
            <Link href={sectionHref(scope, page.nextCursor)} className="text-link" rel="next">
              Older <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}
