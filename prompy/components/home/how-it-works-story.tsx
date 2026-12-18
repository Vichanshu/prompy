import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { StoryStep } from "./story-step";
import { InkFilters } from "./story-parts";
import { StuckPanel } from "./story-panel-stuck";
import { AhaPanel } from "./story-panel-aha";
import { ResultsPanel } from "./story-panel-results";

const steps = [
  {
    label: "01 / STUCK",
    title: "A blank box",
    text: "You know what you need, just not how to ask for it. The empty input stares back.",
    tone: "stuck",
    Art: StuckPanel,
  },
  {
    label: "02 / FIND",
    title: "A prompt that works",
    text: "Search in plain words, read the example output, then copy the prompt in one click.",
    tone: "aha",
    Art: AhaPanel,
  },
  {
    label: "03 / RESULTS",
    title: "Real, structured results",
    text: "Use it in your AI tool and get a plan, a checklist or neat notes you can act on.",
    tone: "done",
    Art: ResultsPanel,
  },
] as const;

/** Three-panel hand-drawn story shown straight under the landing hero. */
export function HowItWorksStory() {
  return (
    <section id="how-it-works" className="section story-section" aria-labelledby="story-title">
      <InkFilters />
      <div className="site-shell">
        <div className="section-heading">
          <div>
            <span className="eyebrow">HOW PROMPY WORKS</span>
            <h2 id="story-title">
              From a blank box to real results<em>.</em>
            </h2>
            <p>Three small moments between being stuck and being done.</p>
          </div>
          <Link href="/explore" className="text-link">
            Try it now <ArrowUpRight size={17} />
          </Link>
        </div>
        <ol className="story-grid">
          {steps.map(({ label, title, text, tone, Art }, index) => (
            <StoryStep key={label} index={index} last={index === steps.length - 1}>
              <figure className="story-card">
                <div className={`story-art story-art-${tone}`}>
                  <Art />
                </div>
                <figcaption className="story-info">
                  <span className="story-label">{label}</span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </figcaption>
              </figure>
            </StoryStep>
          ))}
        </ol>
      </div>
    </section>
  );
}
