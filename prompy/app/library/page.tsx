import { LibraryList } from "@/components/library/library-list";
import { LibraryTabs } from "@/components/library/library-tabs";
import { requireSession } from "@/lib/auth/session";
import { LIBRARY_PAGE_SIZE, decodeCursor, parseScope } from "@/lib/library/query";
import { countLibrary, listLibrary } from "@/lib/server/library";

type SearchParams = Promise<{ tab?: string | string[]; cursor?: string | string[] }>;

/** The signed-in user's own prompts. Read on the server for that user only; never cached or shared. */
export default async function Library({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireSession("/library");
  const raw = await searchParams;
  // Anything unrecognised (an old tab name, a mangled cursor) opens the first page of Private.
  const scope = parseScope(raw.tab) ?? "private";
  const cursor = decodeCursor(raw.cursor) ?? null;

  const [page, counts] = await Promise.all([
    listLibrary(session.user.id, scope, LIBRARY_PAGE_SIZE, cursor),
    countLibrary(session.user.id),
  ]);

  return (
    <main className="site-shell standard-page library-page">
      <div className="page-heading compact">
        <span className="eyebrow">YOUR SPACE</span>
        <h1>
          Your prompt library<em>.</em>
        </h1>
        <p>Keep your own prompts close, edit them, and get them ready to share.</p>
      </div>
      <div className="library-layout">
        <LibraryTabs scope={scope} counts={counts} />
        <LibraryList scope={scope} page={page} paged={cursor !== null} />
      </div>
      <p className="library-note">
        Starred and purchased prompts will appear here once stars and payments are connected.
      </p>
    </main>
  );
}
