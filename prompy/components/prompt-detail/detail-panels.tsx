"use client";

import { useState } from "react";
import type { PromptDetail } from "@/lib/prompt-detail/types";
import { OutputPanel } from "./output-panel";
import { PromptPanel } from "./prompt-panel";

/**
 * The two panels share the selected model version: switching model changes
 * both the prompt on the left and the example output on the right. `detail`
 * comes from the server serializer, so locked versions carry no text.
 */
export function DetailPanels({ detail }: { detail: PromptDetail }) {
  const [versionKey, setVersionKey] = useState(detail.versions[0]?.key ?? "");
  const [exampleIndex, setExampleIndex] = useState(0);
  const version = detail.versions.find((item) => item.key === versionKey) ?? detail.versions[0];
  const example = version?.examples[exampleIndex] ?? version?.examples[0];

  const selectVersion = (key: string) => {
    setVersionKey(key);
    setExampleIndex(0);
  };

  return (
    <div className="detail-panels">
      <PromptPanel detail={detail} version={version} example={example} onSelect={selectVersion} />
      <OutputPanel
        detail={detail}
        version={version}
        example={example}
        exampleIndex={exampleIndex}
        onExample={setExampleIndex}
      />
    </div>
  );
}
