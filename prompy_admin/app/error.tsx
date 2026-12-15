"use client";

import { EmptyState } from "@/components/empty-state";

/**
 * Shows no error text: messages can name tables, queries or people. The digest
 * lets staff find the matching line in the server log.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <EmptyState
      eyebrow="SOMETHING WENT WRONG"
      title="This page could not be shown."
      action={
        <button type="button" className="button" onClick={reset}>
          Try again
        </button>
      }
    >
      {error.digest ? `Reference: ${error.digest}` : "Try again in a moment."}
    </EmptyState>
  );
}
