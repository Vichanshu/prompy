"use client";

import { useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Star } from "lucide-react";
import { signInHref } from "@/lib/auth/redirect";
import {
  optimisticStar,
  parseStarState,
  settledStar,
  STAR_MESSAGES,
  starCountLabel,
  starErrorMessage,
  type StarView,
} from "@/lib/stars/state";

/**
 * Star / unstar a public prompt. Optimistic: it flips at once, then settles
 * on the server's answer, and rolls back with a message on any failure.
 * One request at a time: clicks while a request is out are ignored, so a
 * star and an unstar can never race. The button is never disabled (that
 * would drop keyboard focus); it is marked aria-busy instead.
 */
export function StarButton({
  promptId,
  title,
  initialStarred,
  initialCount,
  compact = false,
  refreshOnChange = false,
}: {
  promptId: string;
  title: string;
  initialStarred: boolean;
  initialCount: number;
  compact?: boolean;
  /** Re-render the page after a change, for lists made of your own stars (Starred). */
  refreshOnChange?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [view, setView] = useState<StarView>({ starred: initialStarred, count: initialCount });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const button = useRef<HTMLButtonElement>(null);

  async function toggle() {
    if (inFlight.current) return;
    inFlight.current = true;
    const before = view;
    const guess = optimisticStar(before);
    setBusy(true);
    setError("");
    setView(guess);
    try {
      const response = await fetch(`/api/me/stars/${encodeURIComponent(promptId)}`, {
        method: guess.starred ? "PUT" : "DELETE",
        cache: "no-store",
      });
      const body: unknown = await response.json().catch(() => null);
      if (response.status === 401) {
        setView(before);
        router.push(signInHref(pathname));
        return;
      }
      const state = response.ok ? parseStarState(body) : null;
      if (!state) {
        setView(before);
        setError(response.ok ? STAR_MESSAGES.failed : starErrorMessage(response.status, body));
        return;
      }
      setView(settledStar(guess, state));
      if (refreshOnChange) {
        // The Starred list, its count and its empty state come from the server.
        // An unstarred card leaves the list, so focus moves to the list first
        // instead of falling back to the top of the page.
        if (!state.starred) button.current?.closest<HTMLElement>("[data-star-list]")?.focus();
        router.refresh();
      }
    } catch {
      setView(before);
      setError(STAR_MESSAGES.offline);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const label = `Star ${title}, ${starCountLabel(view.count)}`;
  return (
    <span className={compact ? "star-control compact" : "star-control"}>
      <button
        ref={button}
        type="button"
        className={`star-button${compact ? " compact" : ""}${view.starred ? " active" : ""}`}
        aria-label={label}
        aria-pressed={view.starred}
        aria-busy={busy}
        title={view.starred ? "Remove your star" : "Star this prompt"}
        onClick={toggle}
      >
        <Star size={compact ? 16 : 18} fill={view.starred ? "currentColor" : "none"} aria-hidden="true" />
        {!compact && <span aria-hidden="true">{view.starred ? "Starred" : "Star"}</span>}
        <span className="star-count" aria-hidden="true">
          {view.count.toLocaleString("en-IN")}
        </span>
      </button>
      <span role="status" className="star-error">
        {error}
      </span>
    </span>
  );
}

/** Read-only count, for listings that cannot be starred (catalog samples, not-yet-public prompts). */
export function StarTally({ count }: { count: number | null }) {
  const label = count === null ? "Star count not available for sample content" : starCountLabel(count);
  return (
    <span className="star-tally" title={label}>
      <Star size={15} aria-hidden="true" />
      <span aria-hidden="true">{count === null ? "—" : count.toLocaleString("en-IN")}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
