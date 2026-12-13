import { notFound } from "next/navigation";
import { catalog, getCreator } from "@/lib/catalog";
import { PromptCard } from "@/components/prompt-card";
import { catalogCard } from "@/lib/discovery/catalog-cards";
import { visiblePromptSlugs } from "@/lib/server/discovery";

export default async function CreatorPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const creator = getCreator(slug);
  if (!creator) notFound();
  const own = catalog.filter((prompt) => prompt.creatorId === creator.id);
  // Only cards whose details page exists in the database (samples may be hidden).
  const visible = await visiblePromptSlugs(own.map((prompt) => prompt.slug));
  const prompts = own.filter((prompt) => visible.has(prompt.slug));
  return (
    <main className="site-shell standard-page">
      <div className="creator-profile">
        <span className="avatar large">{creator.initials}</span>
        <div>
          <span className="eyebrow">
            {creator.official
              ? "OFFICIAL PROMPY CREATOR"
              : "SAMPLE COMMUNITY CREATOR"}
          </span>
          <h1>
            {creator.name}
            <em>.</em>
          </h1>
          <p>{creator.bio}</p>
          <small>{creator.handle}</small>
        </div>
      </div>
      <div className="section-heading">
        <div>
          <span className="eyebrow">PUBLIC LISTINGS ONLY</span>
          <h2>Published examples</h2>
        </div>
      </div>
      <div className="prompt-grid">
        {prompts.map((prompt) => (
          <PromptCard key={prompt.id} prompt={catalogCard(prompt)} />
        ))}
      </div>
      <p className="browse-footnote">
        Private prompts, drafts, and account details are never part of creator
        profiles.
      </p>
    </main>
  );
}
