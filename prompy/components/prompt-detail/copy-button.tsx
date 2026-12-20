"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { track } from "@/lib/analytics/client";
import type { PromptDetail } from "@/lib/prompt-detail/types";

/** What a copy counts as: a listed prompt by id, the owner's own unlisted prompt without one, or nothing. */
export type CopyTarget = { promptId: string; part: "main" | "variant" | "example" } | "library" | null;

export function copyTarget(detail: PromptDetail, part: "main" | "variant" | "example"): CopyTarget {
  if (detail.status === "published" && detail.visibility === "public") return { promptId: detail.id, part };
  return detail.viewer.isOwner ? "library" : null;
}

/** Copies text the server already decided this viewer may read. */
export function CopyButton({
  text,
  label = "Copy prompt",
  what = "Prompt",
  compact = false,
  target = null,
}: {
  text: string;
  label?: string;
  /** Named in the screen-reader announcement, e.g. "Sample input". */
  what?: string;
  /** A small button for secondary blocks such as the sample input. */
  compact?: boolean;
  target?: CopyTarget;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state !== "copied") return;
    const timer = window.setTimeout(() => setState("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
      // A second click while it still says "Copied" is the same copy.
      if (state === "copied" || !target) return;
      if (target === "library") track("library_action", { action: "copied" });
      else track("prompt_copied", target);
    } catch {
      setState("failed");
    }
  };

  return (
    <>
      <button type="button" className={compact ? "copy-compact" : "button button-outline copy-button"} onClick={copy}>
        {state === "copied" ? <Check size={compact ? 13 : 16} aria-hidden="true" /> : <Copy size={compact ? 13 : 16} aria-hidden="true" />}
        {state === "copied" ? "Copied" : label}
      </button>
      <span className="sr-only" aria-live="polite">
        {state === "copied" ? `${what} copied to clipboard.` : ""}
      </span>
      {state === "failed" && (
        <p role="alert" className="form-error copy-error">
          Clipboard access failed. Select and copy the text manually.
        </p>
      )}
    </>
  );
}
