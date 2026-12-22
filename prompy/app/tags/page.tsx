import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { EmptyState } from "@/components/ui/empty-state";
import { tagHref } from "@/lib/discovery/query";
import type { TagSummary } from "@/lib/discovery/types";
import { listPublicTags, MAX_LISTED_TAGS } from "@/lib/server/discovery";
import { TAGS_SEO } from "@/lib/seo/copy";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = pageMetadata(TAGS_SEO);

export default async function Tags() {
  await connection(); // counts change as prompts are published
  const tags = await listPublicTags();
  const topics = tags.filter((tag) => !tag.aiTool);
  const tools = tags.filter((tag) => tag.aiTool);
  return (
    <main className="site-shell standard-page">
      <div className="page-heading compact">
        <span className="eyebrow">FOLLOW A THREAD</span>
        <h1>
          Browse by tag<em>.</em>
        </h1>
        <p>
          Topics and AI tools used by published prompts, most used first
          {tags.length === MAX_LISTED_TAGS ? ` (top ${MAX_LISTED_TAGS})` : ""}.
        </p>
      </div>
      {tags.length ? (
        <>
          <TagSection title="Topics" tags={topics} hash />
          <TagSection title="AI tools" tags={tools} />
        </>
      ) : (
        <EmptyState
          title="No tags yet"
          description="Tags appear here once published prompts use them."
          href="/explore"
          action="Explore prompts"
        />
      )}
    </main>
  );
}

function TagSection({ title, tags, hash = false }: { title: string; tags: TagSummary[]; hash?: boolean }) {
  if (!tags.length) return null;
  return (
    <section className="tag-index" aria-labelledby={`tags-${title}`}>
      <h2 id={`tags-${title}`}>{title}</h2>
      <ul>
        {tags.map((tag) => (
          <li key={tag.slug}>
            <Link href={tagHref(tag.slug)} className="tag-chip">
              {hash ? "#" : ""}
              {tag.name}
              <span className="sr-only">, </span>
              <span>
                {tag.promptCount}
                <span className="sr-only">{tag.promptCount === 1 ? " prompt" : " prompts"}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
