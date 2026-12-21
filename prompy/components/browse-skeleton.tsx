import { SkeletonPromptCard } from "@/components/ui/page-skeletons";
import { LoadingMessage } from "@/components/ui/loading-message";

/** Placeholder shown while a listing loads. */
export function BrowseSkeleton() {
  return (
    <main className="site-shell standard-page" role="status" aria-label="Loading prompts">
      <span className="sr-only">Loading prompts…</span>
      <LoadingMessage />
      <div className="skeleton-stack" aria-hidden="true">
        <span className="skeleton-block skeleton-pill" />
        <span className="skeleton-block skeleton-hero-title" />
      </div>
      <div className="prompt-grid browse-skeleton" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <SkeletonPromptCard key={index} />
        ))}
      </div>
    </main>
  );
}

/** Placeholder for the results column while a new search or filter loads. */
export function ResultsSkeleton() {
  return (
    <div className="browse-results" role="status" aria-label="Loading results">
      <span className="sr-only">Finding prompts…</span>
      <LoadingMessage />
      <div className="results-top" aria-hidden="true">
        <span className="skeleton-block skeleton-pill" />
        <span className="skeleton-block skeleton-pill short" />
      </div>
      <div className="prompt-grid browse-skeleton" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <SkeletonPromptCard key={index} />
        ))}
      </div>
    </div>
  );
}
