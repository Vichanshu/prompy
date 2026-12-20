import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { catalog, collections } from "@/lib/catalog";
import { PromptCard } from "@/components/prompt-card";
import { requireSession } from "@/lib/auth/session";
import { listPublicCardsBySlugs } from "@/lib/server/discovery";
import { withViewerStars } from "@/lib/server/stars";
import { TrackView } from "@/components/analytics/track-page";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const collection = collections.find((item) => item.slug === slug);
  return { title: `${collection?.title ?? "Collection"} · Prompy` };
}

export default async function CollectionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const collection = collections.find((item) => item.slug === slug);
  if (!collection) notFound();
  const session = await requireSession(`/collections/${collection.slug}`);
  // The collection names sample prompts; their cards come from the database,
  // so only prompts that are listed here show, with real star counts.
  const slugs = collection.ids.flatMap((id) => catalog.find((item) => item.id === id)?.slug ?? []);
  const prompts = await withViewerStars(await listPublicCardsBySlugs(slugs), session.user.id);
  return (
    <>
      <TrackView />
      <main className="site-shell standard-page">
        <Link href="/collections" className="back-link">
          <ArrowLeft size={16} /> All collections
        </Link>
        <div className="page-heading compact">
          <span className="eyebrow">CURATED PATH / SAMPLE CONTENT</span>
          <h1>
            {collection.title}
            <em>.</em>
          </h1>
          <p>{collection.description}</p>
        </div>
        {prompts.length ? (
          <div className="prompt-grid">
            {prompts.map((prompt) => (
              <PromptCard key={prompt.id} prompt={prompt} />
            ))}
          </div>
        ) : (
          <p className="browse-footnote">The prompts in this collection are not available here yet.</p>
        )}
      </main>
    </>
  );
}
