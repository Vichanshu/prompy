import type { DetailExample, PromptDetail, PromptVersion } from "@/lib/prompt-detail/types";
import { copyTarget } from "./copy-button";
import { versionLabel } from "./model-select";
import { outputKindLabel, outputRenderers } from "./outputs";
import { CopyButton } from "./copy-button";
import { VisitButton } from "./visit-button";

/** Right panel: the selected version's example output, rendered by its kind. */
export function OutputPanel({
  detail,
  version,
  example,
  exampleIndex,
  onExample,
}: {
  detail: PromptDetail;
  version: PromptVersion | undefined;
  example: DetailExample | undefined;
  exampleIndex: number;
  onExample: (index: number) => void;
}) {
  const examples = version?.examples ?? [];
  const Renderer = example ? outputRenderers[example.kind] : null;
  return (
    <section className="read-panel example-panel" aria-labelledby="output-panel-title">
      <div className="panel-top">
        <div>
          <span className="eyebrow">
            02 / {example ? outputKindLabel[example.kind].toUpperCase() : "OUTPUT"}
          </span>
          <h2 id="output-panel-title">Example output</h2>
        </div>
        <div className="panel-actions">
          {example && example.kind === "text" && example.output.trim() && (
            <CopyButton
              key={example.id}
              text={example.output}
              label="Copy output"
              what="Example output"
              target={copyTarget(detail, "example")}
            />
          )}
          {example?.visitUrl && <VisitButton href={example.visitUrl} />}
        </div>
      </div>
      {examples.length > 1 && (
        <div className="example-tabs" role="group" aria-label="Examples">
          {examples.map((item, index) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={index === exampleIndex}
              onClick={() => onExample(index)}
            >
              Example {index + 1}
            </button>
          ))}
        </div>
      )}
      <p className="panel-helper">
        A saved example for prompt version {detail.revision}
        {version?.examplesFromMain && version.modelName
          ? `. No separate example for ${versionLabel(version)} yet, so this is the main prompt's.`
          : "."}{" "}
        Results vary with the AI tool and the input you give it.
      </p>
      {example && Renderer ? (
        <Renderer key={example.id} example={example} copyTarget={copyTarget(detail, "example")} />
      ) : (
        <div className="example-text">No example output has been saved for this prompt yet.</div>
      )}
      {example && (
        <div className="example-foot">
          <span>{example.modelName ? `Made with ${example.modelName}` : "AI tool not recorded"}</span>
          {example.generatedOn && <span>Generated {example.generatedOn}</span>}
        </div>
      )}
    </section>
  );
}
