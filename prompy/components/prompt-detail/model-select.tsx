"use client";

import { ChevronDown } from "lucide-react";
import type { PromptVersion } from "@/lib/prompt-detail/types";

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
  return (
    <label className="model-select">
      <span className="sr-only">Prompt version for model</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {versions.map((version) => (
          <option key={version.key} value={version.key}>
            {versionLabel(version)}
            {version.recommended ? " · Best" : ""}
          </option>
        ))}
      </select>
      <ChevronDown size={14} aria-hidden="true" />
    </label>
  );
}
