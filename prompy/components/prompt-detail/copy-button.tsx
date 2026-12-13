"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

/** Copies text the server already decided this viewer may read. */
export function CopyButton({ text, label = "Copy prompt" }: { text: string; label?: string }) {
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
      <button type="button" className="button button-outline copy-button" onClick={copy}>
        {state === "copied" ? <Check size={16} /> : <Copy size={16} />}
        {state === "copied" ? "Copied" : label}
      </button>
      {state === "failed" && (
        <p role="alert" className="form-error copy-error">
          Clipboard access failed. Select and copy the text manually.
        </p>
      )}
    </>
  );
}
