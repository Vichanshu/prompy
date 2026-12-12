import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { catalog, collections } from "@/lib/catalog";
import { PromptCard } from "@/components/prompt-card";

export default async function CollectionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const collection = collections.find((item) => item.slug === slug);
  if (!collection) notFound();
  const prompts = collection.ids
    .map((id) => catalog.find((item) => item.id === id))
    .filter((item) => item !== undefined);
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
          <PromptCard key={prompt.id} prompt={prompt} />
        ))}
      </div>
    </main>
  );
}
