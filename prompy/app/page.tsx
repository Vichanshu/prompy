import type { Metadata } from "next";
import TerrainContour from "@/components/ui/terrain-contour";
import { HowItWorksStory } from "@/components/home/how-it-works-story";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
} from "lucide-react";
import { connection } from "next/server";
import { listCollections, type CollectionSummary } from "@/lib/server/collections";
import { promptCountLabel } from "@/lib/collections/definitions";
import { getSession } from "@/lib/auth/session";
import { listFeaturedPrompts, listHubs } from "@/lib/server/discovery";
import { withViewerStars } from "@/lib/server/stars";
import type { HubSummary, PromptCardData } from "@/lib/discovery/types";
import { PromptCard } from "@/components/prompt-card";
import { HubCard } from "@/components/hub-card";
import { CreatorCard } from "@/components/profile/creator-card";
import { listCreators, type CreatorSummary } from "@/lib/server/public-profiles";
import { HomeFaq } from "@/components/home/home-faq";
import { JsonLdScript } from "@/components/seo/json-ld";
import { HOME_SEO } from "@/lib/seo/copy";
import { organizationLd, websiteLd } from "@/lib/seo/json-ld";
import { pageMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = pageMetadata(HOME_SEO);

/** Database data for the landing page, which must still render if the database is down. */
async function loadHomeData(): Promise<{
  featured: PromptCardData[];
  hubs: HubSummary[];
  creators: CreatorSummary[];
  collections: CollectionSummary[];
}> {
  await connection();
  try {
    const [featured, hubs, makers, session, collections] = await Promise.all([
      listFeaturedPrompts(4),
      listHubs(),
      listCreators(1),
      getSession(),
      listCollections().catch(() => {
        console.error("[prompy] home page collections unavailable");
        return [];
      }),
    ]);
    return {
      featured: await withViewerStars(featured, session?.user.id ?? null),
      hubs,
      creators: makers.creators.slice(0, 3),
      collections,
    };
  } catch (error) {
    console.error("[prompy] home page data unavailable:", error);
    return { featured: [], hubs: [], creators: [], collections: [] };
  }
}

export default async function Home() {
  const { featured, hubs, creators, collections } = await loadHomeData();
  const hubSlugs = hubs.map((hub) => hub.slug);
  return (
    <main>
      <JsonLdScript data={[organizationLd(process.env), websiteLd(process.env, HOME_SEO.description)]} />
      <TerrainContour hubSlugs={hubSlugs} />
      <HowItWorksStory />
      <section className="section site-shell">
        <div className="section-heading">
          <div>
            <span className="eyebrow">START SOMEWHERE USEFUL</span>
            <h2>
              Prompts made for real tasks<em>.</em>
            </h2>
            <p>
              Preview the result, understand the inputs, then make the idea your
              own.
            </p>
          </div>
          <Link href="/explore" className="text-link">
            Explore all <ArrowUpRight size={17} />
          </Link>
        </div>
        {featured.length ? (
          <div className="prompt-grid featured-grid">
            {featured.map((prompt) => (
              <PromptCard key={prompt.id} prompt={prompt} />
            ))}
          </div>
        ) : (
          <p className="browse-footnote">
            Published prompts will appear here as soon as creators share them.
          </p>
        )}
      </section>
      <section className="section section-tint">
        <div className="site-shell">
          <div className="section-heading">
            <div>
              <span className="eyebrow">FIELDS TO EXPLORE</span>
              <h2>
                Follow your own path<em>.</em>
              </h2>
              <p>
                From exam prep to a clearer workday, find a route that fits your
                task.
              </p>
            </div>
            <Link href="/hubs" className="text-link">
              All hubs <ArrowUpRight size={17} />
            </Link>
          </div>
          <div className="hub-grid home-hubs">
            {hubs.slice(0, 4).map((hub, index) => (
              <HubCard key={hub.slug} hub={hub} index={index} />
            ))}
          </div>
        </div>
      </section>
      <section className="feature-strip">
        <div className="site-shell feature-strip-inner">
          <div>
            <span className="eyebrow">CURATED PATHS</span>
            <h2>Start with a collection.</h2>
            <p>Small sets of prompts for moments that matter.</p>
          </div>
          <div className="collection-mini-list">
            {collections.slice(0, 3).map((item) => (
              <Link key={item.slug} href={`/collections/${item.slug}`}>
                <span>{item.title}<small className="collection-mini-count">{promptCountLabel(item.total)}</small></span>
                <ArrowRight size={19} />
              </Link>
            ))}
            <Link href="/collections"><span>{collections.length ? "View all collections" : "Explore collections"}</span><ArrowUpRight size={19} /></Link>
          </div>
        </div>
      </section>
      {creators.length > 0 && (
        <section className="section site-shell">
          <div className="section-heading">
            <div>
              <span className="eyebrow">THE PEOPLE BEHIND THE PROMPTS</span>
              <h2>
                Meet the makers<em>.</em>
              </h2>
              <p>
                Every public listing shows who made it. Team authored and
                community work stay distinct.
              </p>
            </div>
            <Link href="/creators" className="text-link">
              All creators <ArrowUpRight size={17} />
            </Link>
          </div>
          <div className="creator-grid">
            {creators.map((creator) => (
              <CreatorCard key={creator.handle} creator={creator} />
            ))}
          </div>
        </section>
      )}
      <HomeFaq />
    </main>
  );
}
