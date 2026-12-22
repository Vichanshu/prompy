import { HubCard } from "@/components/hub-card";
import { EmptyState } from "@/components/ui/empty-state";
import { connection } from "next/server";
import { listHubs } from "@/lib/server/discovery";
import type { Metadata } from "next";
import { HUBS_SEO } from "@/lib/seo/copy";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = pageMetadata(HUBS_SEO);

export default async function Hubs() {
  await connection(); // counts change as prompts are published
  const hubs = await listHubs();
  return (
    <main className="site-shell standard-page">
      <div className="page-heading compact">
        <span className="eyebrow">FOLLOW YOUR CURIOSITY</span>
        <h1>
          Explore the hubs<em>.</em>
        </h1>
        <p>Find prompts by the kind of work you need to do.</p>
      </div>
      {hubs.length ? (
        <div className="hub-grid">
          {hubs.map((hub, index) => (
            <HubCard key={hub.slug} hub={hub} index={index} />
          ))}
        </div>
      ) : (
        <EmptyState
          title="No hubs yet"
          description="Hubs appear here once they are added to the database. Run npm run db:seed to add the starting set."
        />
      )}
    </main>
  );
}
