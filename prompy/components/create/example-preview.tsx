import { draftExample } from "@/lib/drafts/example";
import type { DraftFields } from "@/lib/drafts/types";
import { outputRenderers } from "@/components/prompt-detail/outputs";
import { VisitButton } from "@/components/prompt-detail/visit-button";

export function ExamplePreview({ fields }: { fields: DraftFields }) {
  const example = draftExample(fields, fields.hub || null);
  if (!example) return <p className="preview-empty">Add an example output, image or demo link.</p>;
  const Renderer = outputRenderers[example.kind];
  return (
    <div>
      {example.visitUrl && <VisitButton href={example.visitUrl} />}
      <Renderer key={`${example.kind}:${example.imageUrl}:${example.visitUrl}`} example={example} />
      {example.modelName && <p className="preview-meta">Made with {example.modelName}</p>}
    </div>
  );
}
