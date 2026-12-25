"use client";

import Link from "next/link";

export default function CollectionsError({ reset }: { reset: () => void }) {
  return (
    <main className="site-shell standard-page collection-empty" role="alert">
      <h1>Collections couldn’t load.</h1>
      <p>Try again in a moment, or browse the prompt catalog.</p>
      <div className="collection-error-actions"><button className="button button-dark" type="button" onClick={reset}>Try again</button><Link className="text-link" href="/explore">Explore prompts</Link></div>
    </main>
  );
}
