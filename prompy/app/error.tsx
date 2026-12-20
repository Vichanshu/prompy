"use client";

import { useEffect } from "react";
import { track } from "@/lib/analytics/client";
import { routeFor } from "@/lib/analytics/visit";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Prompy route error", error);
    // Counted by page and kind only (issue #104): never the message or digest.
    track("client_error", { route: routeFor(window.location.pathname), error: error.name === "ChunkLoadError" ? "chunk" : "page" });
  }, [error]);

  return (
    <main className="site-shell standard-page">
      <span className="eyebrow">PROMPY / PAGE ERROR</span>
      <h1>Something went wrong.</h1>
      <p>Try loading this page again.</p>
      <button type="button" className="button button-dark" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
