import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import type { LibraryPage, LibraryScope } from "@/lib/library/types";
import { LibraryRow } from "./library-row";

const HEADING: Record<LibraryScope, { eyebrow: string; title: string; note: string }> = {
  private: {
    eyebrow: "PRIVATE",
    title: "Only in your space",
    note: "Only you can open these. Mark one ready when you want to publish it.",
  },
  ready: {
    eyebrow: "READY TO PUBLISH",
    title: "Waiting for review",
    note: "Still private to you. Review and publishing come in a later step; until then nobody else can see these.",
  },
  published: {
    eyebrow: "PUBLISHED",
    title: "Your public work",
    note: "These are live in the catalog.",
  },
};

const EMPTY: Record<LibraryScope, { title: string; description: string }> = {
  private: {
    title: "A place for your own prompts",
    description: "Create a prompt and it stays private to you until you decide otherwise.",
  },
  ready: {
    title: "Nothing marked ready yet",
    description: "Open a private prompt and choose Mark ready to publish once it has a description, text and a hub.",
  },
  published: {
    title: "Nothing published yet",
    description: "Prompts you publish will appear here once review is available.",
  },
};

export function LibraryList({ scope, page, paged }: { scope: LibraryScope; page: LibraryPage; paged: boolean }) {
  const heading = HEADING[scope];
  const href = (cursor: string) => `/library?tab=${scope}&cursor=${encodeURIComponent(cursor)}`;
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
      <div id="library-results" tabIndex={-1}>
        {page.items.length ? (
          <ul className="local-list">
            {page.items.map((item) => (
              <LibraryRow key={item.id} item={item} scope={scope} />
            ))}
          </ul>
        ) : (
          <EmptyState {...EMPTY[scope]} href="/create" action="Create a prompt" />
        )}
      </div>
      {(paged || page.nextCursor) && (
        <nav className="library-pager" aria-label="More prompts">
          {paged ? (
            <Link href={`/library${scope === "private" ? "" : `?tab=${scope}`}`} className="text-link">
              Back to newest
            </Link>
          ) : (
            <span />
          )}
          {page.nextCursor && (
            <Link href={href(page.nextCursor)} className="text-link" rel="next">
              Older <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}
