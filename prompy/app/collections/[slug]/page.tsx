import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { findCollection, promptCountLabel } from "@/lib/collections/definitions";
import { PromptCard } from "@/components/prompt-card";
import { Pager } from "@/components/browse/pager";
import { CollectionEmptyState } from "@/components/collections/empty-state";
import { requireSession } from "@/lib/auth/session";
import { parseBrowseParams } from "@/lib/discovery/query";
import { listCollectionPrompts } from "@/lib/server/collections";
import { withViewerStars } from "@/lib/server/stars";
import { TrackView } from "@/components/analytics/track-page";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props) {
  const collection = findCollection((await params).slug);
  return { title: collection ? `${collection.title} | Prompy` : "Collection not found | Prompy" };
}

export default async function CollectionPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const collection = findCollection(slug);
  if (!collection) notFound();
  const basePath = `/collections/${collection.slug}`;
  const session = await requireSession(basePath);
  const raw = await searchParams;
  const query = parseBrowseParams({ cursor: raw.cursor, sort: "newest" });
  const page = await listCollectionPrompts(collection, query.cursor);
  const prompts = await withViewerStars(page.prompts, session.user.id);
  return (
    <>
      <TrackView />
      <main className="site-shell standard-page collection-detail-page">
        <Link href="/collections" className="back-link"><ArrowLeft size={16} aria-hidden="true" /> All collections</Link>
        <div className="page-heading compact collection-heading">
          <span className="eyebrow">{collection.outcome}</span>
          <h1>{collection.title}<em>.</em></h1>
          <p>{collection.description}</p>
        </div>
        <div className="collection-intro"><p>{promptCountLabel(page.total)}</p><span>Newest first · Updated as matching prompts are published</span></div>
        {prompts.length ? (
          <div className="prompt-grid">{prompts.map((prompt) => <PromptCard key={prompt.id} prompt={prompt} />)}</div>
        ) : <CollectionEmptyState title={query.cursor ? "This page has changed." : "A little room for what comes next."} paged={Boolean(query.cursor)} />}
        {query.cursor && !prompts.length ? (
          <Link href={basePath} className="text-link">Return to the first page</Link>
        ) : <Pager page={page} basePath={basePath} filters={{}} sort="newest" />}
      </main>
    </>
  );
}
