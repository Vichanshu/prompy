import { LIMITS } from "@/lib/drafts/limits";
import { SelectField, TextArea, TextField } from "./fields";
import { isOutputKind } from "@/lib/prompt-detail/output";
import { TagInput } from "./tag-input";
import type { EditorOptions, SectionProps } from "./types";

export function ExampleSection({
  fields,
  errors,
  update,
  options,
}: SectionProps & { options: EditorOptions }) {
  return (
    <section className="form-card">
      <span className="eyebrow">03 / SAVED EXAMPLE</span>
      <h2>What might it produce?</h2>
      <SelectField
        label="Output format"
        value={fields.exampleKind}
        onChange={(value) => update({ exampleKind: isOutputKind(value) ? value : "" })}
        emptyLabel="Choose automatically"
        options={[
          { value: "text", label: "Text" },
          { value: "code", label: "Code" },
          { value: "image", label: "Image or screenshot" },
          { value: "website", label: "Website or app" },
        ]}
        error={errors.exampleKind}
      />
      <TextField
        label="Output image URL"
        hint="Public image · also used as the thumbnail"
        value={fields.exampleImageUrl}
        onChange={(exampleImageUrl) => update({ exampleImageUrl })}
        maxLength={LIMITS.exampleUrl}
        error={errors.exampleImageUrl}
        placeholder="https://example.com/output-screenshot.jpg"
      />
      <TextField
        label="Output or demo URL"
        value={fields.exampleUrl}
        onChange={(exampleUrl) => update({ exampleUrl })}
        maxLength={LIMITS.exampleUrl}
        error={errors.exampleUrl}
        placeholder="https://example.com/your-output"
      />
      <TextArea
        label="Example output"
        value={fields.exampleOutput}
        onChange={(exampleOutput) => update({ exampleOutput })}
        rows={7}
        maxLength={LIMITS.example}
        error={errors.exampleOutput}
        placeholder="A saved result, or a caption and attribution for the image or demo."
      />
      <TextArea
        label="Sample input or context"
        value={fields.exampleInput}
        onChange={(exampleInput) => update({ exampleInput })}
        rows={4}
        maxLength={LIMITS.example}
        error={errors.exampleInput}
        placeholder="Synthetic or authorised material used for this example. No private or client data."
      />
      <div className="form-row">
        <TextField
          label="AI tool or model used"
          value={fields.exampleModel}
          onChange={(exampleModel) => update({ exampleModel })}
          maxLength={LIMITS.exampleModel}
          error={errors.exampleModel}
          placeholder="Only if you actually used one"
        />
        <TagInput
          label="Works with"
          hint="AI tools"
          values={fields.aiTools}
          onChange={(aiTools) => update({ aiTools })}
          suggestions={options.aiTools}
          max={LIMITS.aiTools}
          error={errors.aiTools}
          placeholder="ChatGPT, Claude"
        />
      </div>
      <TextField
        label="Source or attribution"
        value={fields.attribution}
        onChange={(attribution) => update({ attribution })}
        maxLength={LIMITS.attribution}
        error={errors.attribution}
        placeholder="Credit a source when needed"
      />
    </section>
  );
}
