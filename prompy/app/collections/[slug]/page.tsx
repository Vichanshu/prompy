import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { catalog, collections } from "@/lib/catalog";
import { PromptCard } from "@/components/prompt-card";
import { catalogCard } from "@/lib/discovery/catalog-cards";
import { visiblePromptSlugs } from "@/lib/server/discovery";

export default async function CollectionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const collection = collections.find((item) => item.slug === slug);
  if (!collection) notFound();
  const listed = collection.ids
    .map((id) => catalog.find((item) => item.id === id))
    .filter((item) => item !== undefined);
  // Only cards whose details page exists in the database (samples may be hidden).
  const visible = await visiblePromptSlugs(listed.map((item) => item.slug));
  const prompts = listed.filter((item) => visible.has(item.slug));
  return (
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
      <div className="prompt-grid">
        {prompts.map((prompt) => (
          <PromptCard key={prompt.id} prompt={catalogCard(prompt)} />
        ))}
      </div>
    </main>
  );
}
