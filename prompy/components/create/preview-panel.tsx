import { LockKeyhole } from "lucide-react";
import { MarkdownView } from "@/components/markdown-view";
import { formatPrice } from "@/lib/config";
import type { DraftFields } from "@/lib/drafts/types";
import { rupeesToMinor } from "@/lib/drafts/text";
import { LIMITS } from "@/lib/drafts/limits";

/** What the listing will look like: prompt on the left, saved example on the right. */
export function PreviewPanel({ fields, hubName }: { fields: DraftFields; hubName?: string }) {
  const paid = fields.access === "paid";
  const minor = paid ? rupeesToMinor(fields.price, LIMITS.priceRupeesMax) : null;
  return (
    <div className="form-card preview-card">
      <span className="eyebrow">
        {hubName ? `${hubName.toUpperCase()} · ` : ""}
        {paid ? (minor ? `PAID · ${formatPrice(minor)}` : "PAID · SET A PRICE") : "FREE"} · PREVIEW
      </span>
      <h2>{fields.title || "Untitled prompt"}</h2>
      <p>{fields.summary || "Add a short description."}</p>
      {fields.tags.length > 0 && (
        <div className="card-tags">
          {fields.tags.map((tag) => (
            <span key={tag}>#{tag}</span>
          ))}
        </div>
      )}
      <div className="preview-panels">
        <div>
          <h3>Prompt</h3>
          {paid ? (
            <div className="preview-locked">
              <pre aria-hidden="true">{fields.body || "Add your prompt text."}</pre>
              <span className="preview-lock-label">
                <LockKeyhole size={15} aria-hidden="true" /> Buyers see this locked until they purchase
              </span>
            </div>
          ) : (
            <pre>{fields.body || "Add your prompt text."}</pre>
          )}
        </div>
        <div>
          <h3>Example output</h3>
          {fields.exampleOutput.trim() ? (
            <MarkdownView text={fields.exampleOutput} className="md-view" />
          ) : (
            <p className="preview-empty">Add an example output.</p>
          )}
          {fields.exampleModel && <p className="preview-meta">Made with {fields.exampleModel}</p>}
        </div>
      </div>
      {fields.exampleInput.trim() && (
        <div className="sample-input">
          <h3>Sample input</h3>
          <MarkdownView text={fields.exampleInput} className="md-view md-muted" />
        </div>
      )}
    </div>
  );
}
