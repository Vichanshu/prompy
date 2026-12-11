"use client";

import { useRouter } from "next/navigation";
import { Star } from "lucide-react";
import { useDemo } from "@/components/providers/demo-provider";

export function StarButton({
  id,
  compact = false,
}: {
  id: string;
  compact?: boolean;
}) {
  const router = useRouter();
  const { ready, signedIn, stars, toggleStar } = useDemo();
  const active = stars.includes(id);
  return (
    <button
      type="button"
      className={
        compact
          ? `star-button compact ${active ? "active" : ""}`
          : `star-button ${active ? "active" : ""}`
      }
      aria-label={active ? "Remove from starred prompts" : "Star this prompt"}
      aria-pressed={active}
      title={
        signedIn
          ? "Saved in this browser demo"
          : "Sign in required to star"
      }
      disabled={!ready}
      onClick={() => {
        if (!signedIn)
          router.push(`/auth?next=${encodeURIComponent(`/prompt/${id}`)}`);
        else toggleStar(id);
      }}
    >
      <Star size={compact ? 17 : 18} fill={active ? "currentColor" : "none"} />
      {!compact && <span>{active ? "Starred" : "Star"}</span>}
      <span className="star-count" aria-label="Public star count unavailable">
        —
      </span>
    </button>
  );
}
