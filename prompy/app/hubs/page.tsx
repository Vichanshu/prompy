import { hubs } from "@/lib/catalog";
import { HubCard } from "@/components/hub-card";

export default function Hubs() {
  return (
    <main className="site-shell standard-page">
      <div className="page-heading compact">
        <span className="eyebrow">FOLLOW YOUR CURIOSITY</span>
        <h1>
          Explore the hubs<em>.</em>
        </h1>
        <p>Find prompts by the kind of work you need to do.</p>
      </div>
      <div className="hub-grid">
        {hubs.map((hub, index) => (
          <HubCard key={hub.slug} hub={hub} index={index} />
        ))}
      </div>
    </main>
  );
}
