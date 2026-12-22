import type { Example } from "@/lib/server/review";
import { ExampleView } from "./example-view";
import { PromptText } from "./prompt-text";

export type PromptPart = { modelName: string | null; isRecommended: boolean; text: string };

/**
 * The three things a reviewer judges first, laid out like the public prompt
 * page: the prompt on the left, and on the right each example's sample input
 * and the output it produced.
 */
export function ReviewContent({
  main,
  variants,
  examples,
  hubSlug,
  mayRead,
}: {
  main: string;
  variants: PromptPart[];
  examples: Example[];
  hubSlug: string | null;
  mayRead: boolean;
}) {
  return (
    <>
      <section className="rp-card" id="content" aria-label="Prompt">
        <div className="rp-card-head">
          <h2>Prompt</h2>
          <span className="eyebrow">01</span>
        </div>
        {mayRead ? (
          <>
            <p className="muted small">Shown as users see it. Opening this page was recorded in the audit log.</p>
            <PromptText label="Main prompt" text={main} empty="(no main text)" />
            {variants.map((variant) => (
              <div key={variant.modelName ?? "variant"} className="review-field">
                <h3>
                  {variant.modelName}
                  {variant.isRecommended ? " (best)" : ""}
                </h3>
                <PromptText label={`${variant.modelName} prompt`} text={variant.text} empty="(no text)" />
              </div>
            ))}
          </>
        ) : (
          <p className="muted">Your role cannot read prompt text.</p>
        )}
      </section>
      <section className="rp-examples" aria-label="Examples">
        <div className="rp-card-head">
          <h2>Examples</h2>
          <span className="eyebrow">02 SAMPLE INPUT · 03 OUTPUT</span>
        </div>
        {examples.length === 0 ? <p className="rp-card muted">No example was saved for this prompt.</p> : null}
        {examples.map((example, index) => (
          <ExampleView key={example.exampleId} example={example} hubSlug={hubSlug} index={index} />
        ))}
      </section>
    </>
  );
}
