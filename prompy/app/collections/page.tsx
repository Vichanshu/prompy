import Link from "next/link";
import { requireSession } from "@/lib/auth/session";
import { listCollections } from "@/lib/server/collections";
import { CollectionCard } from "@/components/collections/collection-card";
import { CollectionEmptyState } from "@/components/collections/empty-state";

export const metadata = { title: "Prompt collections | Prompy" };

export default async function Collections() {
  await requireSession("/collections");
  const collections = await listCollections();
  return (
    <main className="site-shell standard-page collections-page">
      <div className="page-heading compact collection-heading">
        <span className="eyebrow">FIND YOUR NEXT STEP</span>
        <h1>A collection for<br />what’s next<em>.</em></h1>
        <p>Pick a task. Find prompts that belong together. From exam prep to your next project, start with a little direction.</p>
      </div>
      <div className="collection-intro">
        <p>Curated themes. Fresh prompts.</p>
        <span>Collections update as matching prompts are published.</span>
        <Link href="/explore" className="text-link">Browse all prompts <span aria-hidden="true">↗</span></Link>
      </div>
      {collections.length ? (
        <div className="collection-grid">{collections.map((collection) => <CollectionCard key={collection.slug} collection={collection} />)}</div>
      ) : <CollectionEmptyState />}
    </main>
  );
}
