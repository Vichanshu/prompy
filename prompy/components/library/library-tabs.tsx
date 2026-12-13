import Link from "next/link";
import { Plus } from "lucide-react";
import { LIBRARY_SCOPES, SCOPE_LABEL, type LibraryCounts, type LibraryScope } from "@/lib/library/types";

/** Section links. Plain links, so the list is always the server's current answer. */
export function LibraryTabs({ scope, counts }: { scope: LibraryScope; counts: LibraryCounts }) {
  return (
    <nav className="library-tabs" aria-label="Library sections">
      {LIBRARY_SCOPES.map((id) => (
        <Link
          key={id}
          href={id === "private" ? "/library" : `/library?tab=${id}`}
          className={scope === id ? "active" : ""}
          aria-current={scope === id ? "page" : undefined}
        >
          {SCOPE_LABEL[id]}
          <span aria-label={`${counts[id]} prompts`}>{counts[id]}</span>
        </Link>
      ))}
      <Link href="/create" className="button button-dark">
        <Plus size={16} aria-hidden="true" /> New prompt
      </Link>
    </nav>
  );
}
