"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { PromptDetail } from "@/lib/prompt-detail/types";
import { OutputPanel } from "./output-panel";
import { PromptPanel } from "./prompt-panel";

type MobilePanelTab = "prompt" | "output";
const MOBILE_TABS: MobilePanelTab[] = ["prompt", "output"];

/**
 * The two panels share the selected model version: switching model changes
 * both the prompt on the left and the example output on the right. `detail`
 * comes from the server serializer, so locked versions carry no text.
 * Below 760px, a pill tab bar switches cleanly between Prompt and Example
 * output while desktop always shows both side by side.
 */
export function DetailPanels({ detail }: { detail: PromptDetail }) {
  const [versionKey, setVersionKey] = useState(detail.versions[0]?.key ?? "");
  const [exampleIndex, setExampleIndex] = useState(0);
  const [mobileTab, setMobileTab] = useState<MobilePanelTab>("prompt");
  // The tabs hide a panel only once they work; without JavaScript both show.
  const [tabbed, setTabbed] = useState(false);
  useEffect(() => setTabbed(true), []);

  const baseId = useId();
  const tabRefs = useRef<Record<MobilePanelTab, HTMLButtonElement | null>>({
    prompt: null,
    output: null,
  });

  const version = detail.versions.find((item) => item.key === versionKey) ?? detail.versions[0];
  const example = version?.examples[exampleIndex] ?? version?.examples[0];

  const selectVersion = (key: string) => {
    setVersionKey(key);
    setExampleIndex(0);
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = MOBILE_TABS.indexOf(mobileTab);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % MOBILE_TABS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + MOBILE_TABS.length) % MOBILE_TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = MOBILE_TABS.length - 1;
    else return;
    event.preventDefault();
    const chosen = MOBILE_TABS[next]!;
    setMobileTab(chosen);
    tabRefs.current[chosen]?.focus();
  };

  return (
    <div className={`detail-panels-wrap${tabbed ? " is-tabbed" : ""}`}>
      <div className="detail-mobile-tabs" role="tablist" aria-label="Prompt or example view">
        {MOBILE_TABS.map((tab) => (
          <button
            key={tab}
            ref={(node) => {
              tabRefs.current[tab] = node;
            }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${tab}`}
            aria-selected={mobileTab === tab}
            aria-controls={`${baseId}-panel-${tab}`}
            tabIndex={mobileTab === tab ? 0 : -1}
            className={mobileTab === tab ? "active" : ""}
            onClick={() => setMobileTab(tab)}
            onKeyDown={onTabKeyDown}
          >
            {tab === "prompt" ? "Prompt" : "Example output"}
          </button>
        ))}
      </div>
      <div className="detail-panels">
        <div
          id={`${baseId}-panel-prompt`}
          className={`detail-panel-slot${mobileTab === "prompt" ? " is-active" : ""}`}
        >
          <PromptPanel detail={detail} version={version} example={example} onSelect={selectVersion} />
        </div>
        <div
          id={`${baseId}-panel-output`}
          className={`detail-panel-slot${mobileTab === "output" ? " is-active" : ""}`}
        >
          <OutputPanel
            detail={detail}
            version={version}
            example={example}
            exampleIndex={exampleIndex}
            onExample={setExampleIndex}
          />
        </div>
      </div>
    </div>
  );
}
