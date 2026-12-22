import { MarkdownView } from "@/components/markdown-view";
import type { DetailExample, PromptDetail, PromptVersion } from "@/lib/prompt-detail/types";
import { CopyButton, copyTarget } from "./copy-button";
import { GuestCopyLink, GuestPrompt } from "./guest-prompt";
import { LockedPrompt } from "./locked-prompt";
import { ModelBadge } from "./model-badge";
import { ModelSelect } from "./model-select";

/** Left panel: the selected model version of the prompt, or its lock. */
export function PromptPanel({
  detail,
  version,
  example,
  onSelect,
}: {
  detail: PromptDetail;
  version: PromptVersion | undefined;
  example: DetailExample | undefined;
  onSelect: (key: string) => void;
}) {
  const many = detail.versions.length > 1;
  return (
    <section className="read-panel prompt-panel" aria-labelledby="prompt-panel-title">
      <div className="panel-top">
        <div>
          <span className="eyebrow">01 / PROMPT</span>
          <h2 id="prompt-panel-title">Prompt</h2>
        </div>
        <div className="panel-actions">
          {many && version && (
            <ModelSelect versions={detail.versions} value={version.key} onChange={onSelect} />
          )}
          {version?.locked && version.preview && <GuestCopyLink slug={detail.slug} />}
          {version && !version.locked && (
            <CopyButton
              key={version.key}
              text={version.text}
              target={copyTarget(detail, version.key === "main" ? "main" : "variant")}
            />
          )}
        </div>
      </div>
      <div className="prompt-meta">
        <ModelBadge model={version?.modelName ?? null} />
        {version?.recommended && many && <span className="best-tag">Best result</span>}
      </div>
      {!version ? (
        <p className="panel-helper">The prompt text for this version is not available.</p>
      ) : version.locked && version.preview ? (
        <GuestPrompt slug={detail.slug} preview={version.preview} />
      ) : version.locked ? (
        <LockedPrompt
          slug={detail.slug}
          preview={detail.lockedPreview}
          priceMinor={detail.priceMinor}
          currency={detail.currency}
        />
      ) : (
        <>
          <p className="panel-helper">
            Replace anything in <code>{"{braces}"}</code> with your own information.
          </p>
          <pre className="prompt-text">{version.text}</pre>
        </>
      )}
      {example?.sampleInput && (
        <div className="sample-input">
          <div className="sample-input-head">
            <h3>{example.sampleInputLabel || "Sample input"}</h3>
            <CopyButton
              key={example.id}
              text={example.sampleInput}
              label="Copy"
              what="Sample input"
              compact
            />
          </div>
          <MarkdownView text={example.sampleInput} className="md-view md-muted" />
        </div>
      )}
    </section>
  );
}
