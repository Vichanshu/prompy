/** Placeholder shown while a listing loads. */
export function BrowseSkeleton() {
  return (
    <main className="site-shell standard-page" role="status" aria-label="Loading prompts">
      <span className="eyebrow">THE DISCOVERY INDEX</span>
      <p>Loading prompts…</p>
      <div className="prompt-grid browse-skeleton" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="prompt-card" />
        ))}
      </div>
    </main>
  );
}

/** Placeholder for the results column while a new search or filter loads. */
export function ResultsSkeleton() {
  return (
    <div className="browse-results" role="status" aria-label="Loading results">
      <div className="results-top">
        <span>Finding prompts…</span>
      </div>
      <div className="prompt-grid browse-skeleton" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="prompt-card" />
        ))}
      </div>
    </div>
  );
}
