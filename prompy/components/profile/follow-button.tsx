"use client";

import { useRef, useState } from "react";

/**
 * Follow / Following toggle. One request at a time: the button is disabled
 * until the server answers, so a follow and an unfollow can never race.
 */
export function FollowButton({
  handle,
  initialFollowing,
  onCount,
}: {
  handle: string;
  initialFollowing: boolean;
  onCount?: (count: number) => void;
}) {
  const [following, setFollowing] = useState(initialFollowing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(0);

  async function toggle() {
    if (busy) return;
    const request = ++latest.current;
    const next = !following;
    setBusy(true);
    setError("");
    setFollowing(next);
    try {
      const response = await fetch(`/api/creators/${encodeURIComponent(handle)}/follow`, {
        method: next ? "PUT" : "DELETE",
      });
      const body: unknown = await response.json().catch(() => null);
      if (request !== latest.current) return;
      if (!response.ok || !body || typeof body !== "object") {
        setFollowing(!next);
        const message = body && typeof body === "object" && "error" in body ? String(body.error) : "";
        setError(message || "Could not update. Try again.");
        return;
      }
      const state = body as { following?: unknown; followerCount?: unknown };
      if (typeof state.following === "boolean") setFollowing(state.following);
      if (typeof state.followerCount === "number") onCount?.(state.followerCount);
    } catch {
      if (request === latest.current) {
        setFollowing(!next);
        setError("Could not update. Check your connection.");
      }
    } finally {
      if (request === latest.current) setBusy(false);
    }
  }

  return (
    <span className="follow-control">
      <button
        type="button"
        className={`button ${following ? "button-outline" : "button-dark"}`}
        aria-pressed={following}
        aria-busy={busy}
        disabled={busy}
        onClick={toggle}
      >
        {following ? "Following" : "Follow"}
      </button>
      <span role="status" className="form-error">
        {error}
      </span>
    </span>
  );
}
