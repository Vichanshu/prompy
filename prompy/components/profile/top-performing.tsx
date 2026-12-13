"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { PromptCard } from "@/components/prompt-card";
import type { PromptCardData } from "@/lib/discovery/types";
import { COLLECTION_KINDS, KIND_LABEL, type CollectionKind } from "@/lib/profiles/tabs";

/** Prompts / Skills / Workflows tabs of the creator's most starred public items. */
export function TopPerforming({ lists }: { lists: Record<CollectionKind, PromptCardData[]> }) {
  const [active, setActive] = useState<CollectionKind>(
    () => COLLECTION_KINDS.find((kind) => lists[kind].length > 0) ?? "prompts",
  );
  const tabs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = COLLECTION_KINDS.indexOf(active);
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    let next: CollectionKind | null = null;
    if (step) next = COLLECTION_KINDS[(index + step + COLLECTION_KINDS.length) % COLLECTION_KINDS.length];
    if (event.key === "Home") next = COLLECTION_KINDS[0];
    if (event.key === "End") next = COLLECTION_KINDS[COLLECTION_KINDS.length - 1];
    if (!next) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  const items = lists[active];
  return (
    <section className="profile-section" aria-labelledby="top-heading">
      <div className="section-heading">
        <div>
          <span className="eyebrow">MOST STARRED FIRST</span>
          <h2 id="top-heading">
            Top performing<em>.</em>
          </h2>
        </div>
      </div>
      <div className="profile-tabs" role="tablist" aria-label="Top performing by type" onKeyDown={onKeyDown}>
        {COLLECTION_KINDS.map((kind) => (
          <button
            key={kind}
            ref={(node) => {
              tabs.current[kind] = node;
            }}
            type="button"
            role="tab"
            id={`top-tab-${kind}`}
            aria-selected={kind === active}
            aria-controls="top-panel"
            tabIndex={kind === active ? 0 : -1}
            className="profile-tab"
            onClick={() => setActive(kind)}
          >
            {KIND_LABEL[kind].title}
          </button>
        ))}
      </div>
      <div id="top-panel" role="tabpanel" aria-labelledby={`top-tab-${active}`}>
        {items.length ? (
          <div className="prompt-grid">
            {items.map((card) => (
              <PromptCard key={card.id} prompt={card} />
            ))}
          </div>
        ) : (
          <p className="profile-empty">No public {KIND_LABEL[active].many} yet.</p>
        )}
      </div>
    </section>
  );
}
