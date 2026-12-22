import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { CreatorCard } from "@/components/profile/creator-card";
import { CREATORS_MAX_PAGE, listCreators } from "@/lib/server/public-profiles";
import { CREATORS_SEO } from "@/lib/seo/copy";
import { listingMetadata } from "@/lib/seo/metadata";

export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  return listingMetadata(CREATORS_SEO, await searchParams);
}
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Creators({ searchParams }: Props) {
  const { page: rawPage } = await searchParams;
  const parsed = typeof rawPage === "string" && /^\d{1,3}$/.test(rawPage) ? Number(rawPage) : 1;
  const page = Math.min(Math.max(parsed, 1), CREATORS_MAX_PAGE);
  const { creators, hasMore } = await listCreators(page);
  return (
    <main className="site-shell standard-page">
      <div className="page-heading compact">
        <span className="eyebrow">AUTHORSHIP MATTERS</span>
        <h1>
          Meet the creators<em>.</em>
        </h1>
        <p>
          Know who made the prompt before you use it. Everyone here has published at least one
          public item; Prompy team authors are listed first.
        </p>
      </div>
      {creators.length ? (
        <div className="creator-grid full">
          {creators.map((creator) => (
            <CreatorCard key={creator.handle} creator={creator} />
          ))}
        </div>
      ) : (
        <p className="profile-empty">
          {page === 1 ? "No creators have published yet." : "No creators on this page."}
        </p>
      )}
      {(page > 1 || (hasMore && page < CREATORS_MAX_PAGE)) && (
        <nav className="pager" aria-label="Pages">
          {page > 1 ? (
            <Link href={page === 2 ? "/creators" : `/creators?page=${page - 1}`} className="button button-outline" rel="prev">
              <ArrowLeft size={16} aria-hidden="true" /> Previous
            </Link>
          ) : (
            <span />
          )}
          {hasMore && page < CREATORS_MAX_PAGE && (
            <Link href={`/creators?page=${page + 1}`} className="button button-outline" rel="next">
              Next <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}
