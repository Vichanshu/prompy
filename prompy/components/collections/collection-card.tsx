import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { CollectionSummary } from "@/lib/server/collections";
import { promptCountLabel } from "@/lib/collections/definitions";

export function CollectionCard({ collection }: { collection: CollectionSummary }) {
  return (
    <Link href={`/collections/${collection.slug}`} className="collection-card" aria-label={`${collection.title}, ${promptCountLabel(collection.total)}`}>
      <div className="collection-card-top"><span>{collection.outcome}</span><ArrowUpRight size={21} aria-hidden="true" /></div>
      <h2>{collection.title}</h2>
      <p>{collection.description}</p>
      <div className="collection-peek">
        <span className="collection-peek-label">Inside this collection</span>
        <ul>
          {collection.previews.map((prompt, index) => <li key={index}>{prompt.title}{prompt.isSample && <small>Sample</small>}</li>)}
        </ul>
      </div>
      <span className="collection-card-end"><span>{promptCountLabel(collection.total)}</span><span>Explore collection <span aria-hidden="true">→</span></span></span>
    </Link>
  );
}
