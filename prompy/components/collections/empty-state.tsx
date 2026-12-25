import Link from "next/link";

export function CollectionEmptyState({ title = "The next useful collection starts here.", paged = false }: { title?: string; paged?: boolean }) {
  return (
    <div className="collection-empty">
      <h2>{title}</h2>
      <p>{paged ? "The prompts on this page may have changed. Return to the first page to see what is available now." : "Matching published prompts will appear here as they become available. In the meantime, explore the rest of the catalog."}</p>
      <Link href="/explore" className="button button-dark">Explore prompts <span aria-hidden="true">↗</span></Link>
    </div>
  );
}
