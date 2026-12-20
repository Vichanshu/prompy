import Link from "next/link";

import { cardAction, reopenAction } from "@/app/(admin)/curation/actions";
import { TryPrompt } from "@/components/curation/try-prompt";
import { SubmitButton } from "@/components/submit-button";
import {
  AI_TOOL_CHOICES, BEST_MODELS, LANGUAGE_CODES, languageLabel, LICENSES, LIMITS, STATUS_LABELS, type LicenseId,
} from "@/lib/curation/rules";
import type { CuratedTag } from "@/lib/curation/tags";
import { formatDateTime } from "@/lib/format";
import type { CurationItem, HubChoice } from "@/lib/server/curation";

/** Tags as ticked chips: untick one to remove it. Adding is a dropdown of existing choices plus a box for new names. */
function TagPicker({
  legend, keepName, pickName, typedName, current, choices, pickLabel, typedLabel,
}: {
  legend: string; keepName: string; pickName: string; typedName: string; current: CuratedTag[]; choices: readonly string[]; pickLabel: string; typedLabel: string;
}) {
  const have = new Set(current.map((tag) => tag.name.toLowerCase()));
  return (
    <fieldset className="chip-group">
      <legend>{legend}</legend>
      <div className="chips">
        {current.length === 0 ? <span className="muted small">None yet.</span> : null}
        {current.map((tag) => (
          <label key={tag.slug} className="chip">
            <input type="checkbox" name={keepName} value={tag.slug} defaultChecked />
            <span>{tag.name}</span>
          </label>
        ))}
      </div>
      {current.length > 0 ? <p className="muted small">Untick a tag to remove it when you save or decide.</p> : null}
      <div className="chip-add">
        <label className="field">
          <span>{pickLabel}</span>
          <select name={pickName} defaultValue="">
            <option value="">Choose…</option>
            {choices.filter((name) => !have.has(name.toLowerCase())).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{typedLabel}</span>
          <input name={typedName} maxLength={LIMITS.typedTags} placeholder="Separate with commas" autoComplete="off" />
        </label>
      </div>
    </fieldset>
  );
}

export function CurationCard({
  item, hubs, tagChoices, view, source,
}: {
  item: CurationItem; hubs: HubChoice[]; tagChoices: string[]; view: "pending" | "second_look"; source: string;
}) {
  const locked = item.status === "published" || item.status === "rejected";
  const licenseLabel = Object.hasOwn(LICENSES, item.license) ? LICENSES[item.license as LicenseId] : item.license;
  return (
    <article className="curation-card" aria-label="Prompt under review">
      <header className="card-head">
        <span className={`status-badge status-${item.status}`}>{STATUS_LABELS[item.status]}</span>
        <p className="muted small">
          From <strong>{item.sourceName}</strong> · {licenseLabel}
          {item.sourceUrl ? (
            <>
              {" "}
              ·{" "}
              <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer nofollow">
                source page
              </a>
            </>
          ) : null}{" "}
          · collected {formatDateTime(item.importedAt).slice(0, 10)}
        </p>
        {item.decidedByHandle || item.decisionNote ? (
          <p className="muted small">
            {item.decidedByHandle ? `Last decided by @${item.decidedByHandle}` : ""}
            {item.decidedAt ? ` on ${formatDateTime(item.decidedAt)}` : ""}
            {item.decisionNote ? ` · note: ${item.decisionNote}` : ""}
          </p>
        ) : null}
        {item.publishError ? (
          <p role="alert" className="form-error">
            Could not be published: {item.publishError}
          </p>
        ) : null}
        {item.status === "published" && item.publishedSlug ? <p className="form-notice">Published as {item.publishedSlug}.</p> : null}
      </header>

      <form action={cardAction} className="form card-form">
        <input type="hidden" name="itemId" value={item.id} />
        <input type="hidden" name="expected" value={item.updatedAt.toISOString()} />
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="source" value={source} />

        <fieldset disabled={locked} className="card-fields">
          <label className="field">
            <span>Title</span>
            <input id="card-title" name="title" defaultValue={item.title} maxLength={LIMITS.title} required />
          </label>
          <label className="field">
            <span>About (a short description shown on the prompt page, up to {LIMITS.about} characters)</span>
            <textarea name="about" rows={2} maxLength={LIMITS.about} defaultValue={item.about} />
          </label>

          <div className="card-split">
            <label className="field">
              <span>Prompt (the input people copy)</span>
              <textarea name="body" rows={12} maxLength={LIMITS.body} defaultValue={item.text} required className="mono" />
            </label>
            <div className="card-example">
              <label className="field">
                <span>Example input (optional values filled in)</span>
                <textarea name="exampleInput" rows={4} maxLength={LIMITS.example} defaultValue={item.exampleInput ?? ""} className="mono" />
              </label>
              <label className="field">
                <span>Example output (what the prompt produces)</span>
                <textarea name="exampleOutput" rows={6} maxLength={LIMITS.example} defaultValue={item.exampleOutput ?? ""} className="mono" />
              </label>
            </div>
          </div>

          <TryPrompt />

          <div className="card-selects">
            <label className="field">
              <span>Hub (required to accept)</span>
              <select name="hubId" defaultValue={item.hubId ?? ""}>
                <option value="">Choose a hub…</option>
                {hubs.map((hub) => (
                  <option key={hub.id} value={hub.id}>
                    {hub.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Language</span>
              <select name="language" defaultValue={item.language}>
                {(LANGUAGE_CODES as readonly string[]).includes(item.language) ? null : <option value={item.language}>{item.language}</option>}
                {LANGUAGE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {languageLabel(code)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Works best with</span>
              <select name="bestModel" defaultValue={item.bestModel ?? ""}>
                <option value="">Any model</option>
                {item.bestModel && !(BEST_MODELS as readonly string[]).includes(item.bestModel) ? <option value={item.bestModel}>{item.bestModel}</option> : null}
                {BEST_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <TagPicker
            legend="Tags" keepName="keepTag" pickName="pickTag" typedName="typedTags" current={item.tags} choices={tagChoices}
            pickLabel="Add an existing tag" typedLabel="Or add new tags"
          />
          <TagPicker
            legend="Works with (tools)" keepName="keepTool" pickName="pickTool" typedName="typedTools" current={item.aiTools} choices={AI_TOOL_CHOICES}
            pickLabel="Add a tool" typedLabel="Or add another tool"
          />

          <details className="more-fields">
            <summary>More details (usage, requirements, limitations, credit)</summary>
            <label className="field">
              <span>How to use it</span>
              <textarea name="usage" rows={3} maxLength={LIMITS.longText} defaultValue={item.usageInstructions} />
            </label>
            <label className="field">
              <span>Requirements</span>
              <textarea name="requirements" rows={2} maxLength={LIMITS.longText} defaultValue={item.requirements} />
            </label>
            <label className="field">
              <span>Limitations</span>
              <textarea name="limitations" rows={2} maxLength={LIMITS.longText} defaultValue={item.limitations} />
            </label>
            <label className="field">
              <span>Credit to the author (shown with the source and licence)</span>
              <input name="credit" maxLength={LIMITS.credit} defaultValue={item.credit ?? ""} />
            </label>
          </details>

          <label className="field">
            <span>Note about this decision (optional, staff only)</span>
            <input name="note" maxLength={LIMITS.note} autoComplete="off" />
          </label>
        </fieldset>

        {locked ? null : (
          <div className="decision-bar" role="group" aria-label="Decide">
            {/* Save is first so pressing Enter in a text box saves and never decides. */}
            <SubmitButton name="action" value="save" className="button secondary-button" pendingText="Saving…">
              Save changes
            </SubmitButton>
            <SubmitButton name="action" value="second_look" className="button warn-button" pendingText="Marking…">
              Needs a second glance
            </SubmitButton>
            <SubmitButton name="action" value="rejected" className="button danger-button" pendingText="Rejecting…">
              Reject
            </SubmitButton>
            <SubmitButton name="action" value="accepted" className="button accept-button" pendingText="Accepting…">
              Accept
            </SubmitButton>
          </div>
        )}
      </form>

      {item.status === "rejected" ? (
        <form action={reopenAction} className="form reopen">
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="expected" value={item.updatedAt.toISOString()} />
          <p className="muted">This prompt was rejected. Put it back in the queue to review it again.</p>
          <SubmitButton className="button secondary-button" pendingText="Reopening…">
            Put back in the queue
          </SubmitButton>
        </form>
      ) : null}
      {item.status === "published" ? (
        <p>
          <Link href="/curation/batch?status=published">See all published</Link>
        </p>
      ) : null}
    </article>
  );
}
