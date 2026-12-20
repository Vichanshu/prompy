"use client";

import { useRef, useState } from "react";

import { TRY_TARGETS, tryUrl } from "@/lib/curation/try";

/**
 * Lets a reviewer run the prompt before deciding: copy it, or open it in an AI chat.
 * It reads the Prompt box of the same form, so unsaved edits are what gets tried.
 */
export function TryPrompt() {
  const root = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState("");

  function currentText(): string {
    const box = root.current?.closest("form")?.querySelector<HTMLTextAreaElement>('textarea[name="body"]');
    return box?.value ?? "";
  }

  async function copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  async function copyOnly() {
    const text = currentText();
    if (!text.trim()) return setMessage("The prompt box is empty.");
    setMessage((await copy(text)) ? "Copied the prompt." : "Could not copy. Select the text in the Prompt box and copy it by hand.");
  }

  async function open(id: (typeof TRY_TARGETS)[number]["id"]) {
    const text = currentText();
    if (!text.trim()) return setMessage("The prompt box is empty.");
    const target = TRY_TARGETS.find((entry) => entry.id === id);
    if (!target) return;
    const url = tryUrl(target, text);
    // Always copy too: a very long prompt cannot travel in the address, so it is pasted instead.
    const copied = await copy(text);
    window.open(url.href, "_blank", "noopener,noreferrer");
    setMessage(
      url.prefilled
        ? `Opened ${target.label} with the prompt filled in.${copied ? " It is also copied." : ""}`
        : `Opened ${target.label}. The prompt is too long to send in a link${copied ? ", so it is copied: paste it there." : ": copy it from the Prompt box."}`,
    );
  }

  return (
    <div ref={root} className="try-panel" role="group" aria-label="Try this prompt">
      <p className="muted small">
        Try it: runs on your own account at that site. Placeholders such as {"{topic}"} stay as written, so fill them in there.
      </p>
      <div className="try-buttons">
        <button type="button" className="button secondary-button" onClick={copyOnly}>
          Copy prompt
        </button>
        {TRY_TARGETS.map((target) => (
          <button key={target.id} type="button" className="button secondary-button" onClick={() => open(target.id)}>
            Try in {target.label}
          </button>
        ))}
      </div>
      <p className="muted small" role="status" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
