import TerrainContour from "@/components/ui/terrain-contour";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Compass,
  Sparkles,
} from "lucide-react";
import { catalog, collections, creators, hubs } from "@/lib/catalog";
import { PromptCard } from "@/components/prompt-card";
import { HubCard } from "@/components/hub-card";

export default function Home() {
  return (
    <main>
      <TerrainContour />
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
        <div className="prompt-grid featured-grid">
          {catalog.slice(0, 4).map((prompt) => (
            <PromptCard key={prompt.id} prompt={prompt} />
          ))}
        </div>
      </section>
      <section className="section section-tint">
        <div className="site-shell">
          <div className="section-heading">
            <div>
              <span className="eyebrow">EIGHT FIELDS TO EXPLORE</span>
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
      <section className="section site-shell">
        <div className="section-heading">
          <div>
            <span className="eyebrow">HOW PROMPY WORKS</span>
            <h2>
              See the result before you begin<em>.</em>
            </h2>
          </div>
        </div>
        <div className="steps-grid">
          <div>
            <Compass size={25} />
            <span>01 / DISCOVER</span>
            <h3>Describe the task</h3>
            <p>
              Search in everyday language or browse a hub. You do not need to
              know prompt jargon.
            </p>
          </div>
          <div>
            <BookOpen size={25} />
            <span>02 / PREVIEW</span>
            <h3>Read the example</h3>
            <p>
              Compare the prompt with a saved example output and the sample
              input behind it.
            </p>
          </div>
          <div>
            <Sparkles size={25} />
            <span>03 / MAKE IT YOURS</span>
            <h3>Adapt and use</h3>
            <p>
              Copy a free prompt or keep your own ideas in a personal space when
              you are ready.
            </p>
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
            {collections.map((item) => (
              <Link key={item.slug} href={`/collections/${item.slug}`}>
                <span>{item.title}</span>
                <ArrowRight size={19} />
              </Link>
            ))}
          </div>
        </div>
      </section>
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
            <Link
              key={creator.id}
              href={`/creator/${creator.id}`}
              className="creator-card"
            >
              <span className="avatar">{creator.initials}</span>
              <span className="creator-card-text">
                <strong>{creator.name}</strong>
                <small>
                  {creator.handle}{" "}
                  {creator.official ? "· Prompy team" : "· Sample creator"}
                </small>
                <em>{creator.bio}</em>
              </span>
              <ArrowUpRight size={18} />
            </Link>
          ))}
        </div>
      </section>
      <section className="closing-section">
        <div className="site-shell">
          <span className="eyebrow">A BETTER WAY TO BEGIN</span>
          <h2>Your next good idea starts here.</h2>
          <Link href="/explore" className="button button-light">
            Explore Prompy <ArrowRight size={17} />
          </Link>
        </div>
      </section>
    </main>
  );
}
