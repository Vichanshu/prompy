import { resolveOutputKind, safeHttpsUrl, siteInfo, stripCodeFence } from "@/lib/prompt-detail/output";
import type { DetailExample } from "@/lib/prompt-detail/types";
import type { DraftFields } from "./types";

/** Unsaved fields use the same URL checks and output formats as a public example. */
export function draftExample(fields: DraftFields, hubSlug: string | null): DetailExample | null {
  const imageUrl = safeHttpsUrl(fields.exampleImageUrl);
  const visitUrl = safeHttpsUrl(fields.exampleUrl);
  if (!fields.exampleOutput.trim() && !imageUrl && !visitUrl) return null;
  const kind = resolveOutputKind({ kind: fields.exampleKind || null, hubSlug, output: fields.exampleOutput, imageUrl, visitUrl });
  return {
    id: "draft-example",
    kind,
    output: kind === "code" ? stripCodeFence(fields.exampleOutput) : fields.exampleOutput,
    sampleInput: fields.exampleInput || null,
    sampleInputLabel: null,
    imageUrl,
    visitUrl,
    site: siteInfo(visitUrl),
    modelName: fields.exampleModel || null,
    generatedOn: null,
  };
}
