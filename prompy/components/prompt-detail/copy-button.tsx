"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

/** Copies text the server already decided this viewer may read. */
export function CopyButton({
  text,
  label = "Copy prompt",
  what = "Prompt",
  compact = false,
}: {
  text: string;
  label?: string;
  /** Named in the screen-reader announcement, e.g. "Sample input". */
  what?: string;
  /** A small button for secondary blocks such as the sample input. */
  compact?: boolean;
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
