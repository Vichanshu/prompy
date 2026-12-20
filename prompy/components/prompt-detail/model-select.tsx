"use client";

import type { PromptVersion } from "@/lib/prompt-detail/types";
import { DesignerSelect } from "@/components/ui/designer-select";

export const versionLabel = (version: PromptVersion) => version.modelName ?? "Any model";

/** Switches between the prompt's model versions. Render only when there are two or more. */
export function ModelSelect({
  versions,
  value,
  onChange,
}: {
  versions: PromptVersion[];
  value: string;
  onChange: (key: string) => void;
}) {
  const options = versions.map((version) => ({
    value: version.key,
    label: `${versionLabel(version)}${version.recommended ? " · Best" : ""}`,
  }));

  return (
    <div className="model-select">
      <DesignerSelect
        compact
        ariaLabel="Prompt version for model"
        value={value}
        onChange={onChange}
        options={options}
      />
    </div>
  );
}
