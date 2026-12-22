import { splitPlaceholders } from "@/lib/review/output";
import { FormatToggle } from "./format-toggle";

/** The prompt as users see it (monospace card, {placeholders} marked), or the exact stored text. */
export function PromptText({ label, text, empty }: { label: string; text: string; empty: string }) {
  if (!text) return <pre className="prompt-text">{empty}</pre>;
  return (
    <FormatToggle
      label={label}
      formatted={
        <pre className="prompt-text rv-prompt">
          {splitPlaceholders(text).map((part, i) =>
            part.placeholder ? (
              <mark key={i} className="rv-ph">
                {part.text}
              </mark>
            ) : (
              <span key={i}>{part.text}</span>
            ),
          )}
        </pre>
      }
      raw={<pre className="prompt-text">{text}</pre>}
    />
  );
}
