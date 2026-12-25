"use client";

import { useState } from "react";
import { LIMITS } from "@/lib/drafts/limits";
import { LANGUAGE_CODES } from "@/lib/drafts/options";
import { languageName } from "@/lib/discovery/query";
import { SelectField, TextArea, TextField } from "./fields";
import { HubRequestPanel } from "./hub-request-panel";
import { TagInput } from "./tag-input";
import type { EditorOptions, SectionProps } from "./types";

/** Not a real hub slug (slugs have no spaces or symbols); picking it opens the request form. */
const REQUEST_HUB_VALUE = "__request_hub__";

export function FoundationsSection({
  fields,
  errors,
  update,
  options,
}: SectionProps & { options: EditorOptions }) {
  const [requesting, setRequesting] = useState(false);
  return (
    <section className="form-card">
      <span className="eyebrow">01 / FOUNDATIONS</span>
      <h2>What does it help with?</h2>
      <TextField
        label="Title"
        required
        value={fields.title}
        onChange={(title) => update({ title })}
        maxLength={LIMITS.title}
        error={errors.title}
        placeholder="e.g. Turn lecture notes into a revision map"
      />
      <TextArea
        label="Short description"
        value={fields.summary}
        onChange={(summary) => update({ summary })}
        maxLength={LIMITS.summary}
        rows={3}
        error={errors.summary}
        placeholder="Describe the task and the expected result."
      />
      <div className="form-row">
        <SelectField
          label="Hub"
          value={fields.hub}
          onChange={(hub) => {
            // The last choice opens the request form instead of picking a hub.
            if (hub === REQUEST_HUB_VALUE) setRequesting(true);
            else update({ hub });
          }}
          emptyLabel="Choose a hub"
          options={[
            ...options.hubs.map((hub) => ({ value: hub.slug, label: hub.name })),
            { value: REQUEST_HUB_VALUE, label: "+ Request a new hub…" },
          ]}
          error={errors.hub}
          footer={
            <button type="button" className="text-button" aria-expanded={requesting} onClick={() => setRequesting(true)}>
              Can&apos;t find your hub? Request one
            </button>
          }
        />
        <SelectField
          label="Language"
          value={fields.language}
          onChange={(language) => update({ language })}
          options={LANGUAGE_CODES.map((code) => ({ value: code, label: languageName(code) }))}
          error={errors.language}
        />
      </div>
      {requesting && <HubRequestPanel onClose={() => setRequesting(false)} />}
      <TagInput
        label="Tags"
        values={fields.tags}
        onChange={(tags) => update({ tags })}
        suggestions={options.topics}
        max={LIMITS.tags}
        error={errors.tags}
        placeholder="revision, study, active recall"
      />
    </section>
  );
}
