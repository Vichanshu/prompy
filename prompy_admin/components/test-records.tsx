import { SubmitButton } from "@/components/submit-button";
import { formatDateTime } from "@/lib/format";
import { dayText, labelText, MODEL_MAX, NOTES_MAX, OUTCOME_LABEL, recordNote, testableState, TEST_OUTCOMES } from "@/lib/labels/rules";
import type { RevisionLabels, TestRecord } from "@/lib/server/tests";
import { recordTestAction } from "@/app/(admin)/prompts/test-actions";

/**
 * The labels and test records of one prompt, with a form to add a record for each version
 * that can be tested now. Each form carries the submission time the page showed, so a
 * version withdrawn and submitted again since is refused. Records have no edit or delete: a
 * wrong one is corrected by a new record, and a version submitted again starts untested.
 */
export function TestRecords({ promptId, back, labels, tests, canRecord, selectedRevisionId }: {
  promptId: string; back: "prompt" | "review"; labels: RevisionLabels[]; tests: TestRecord[]; canRecord: boolean; selectedRevisionId?: string;
}) {
  const options = labels.filter((l) => testableState(l.state) && l.submittedAt && (!selectedRevisionId || l.revisionId === selectedRevisionId));
  const today = dayText(new Date());
  return (
    <>
      <h2>Labels and test records</h2>
      <p className="muted">Reviewed comes from an approving decision. Tested needs a pass with a model and a day; a newer fail for the same model takes it away. A version that is withdrawn and submitted again starts untested, because its text may have changed. Test records cannot be edited.</p>
      <ul className="plain-list">
        {labels.map((l) => (
          <li key={l.revisionId}>
            v{l.version}: {labelText(l)}{l.passes + l.fails ? ` (${l.passes} passed, ${l.fails} failed)` : ""}
            {l.earlierRecords ? ` · ${l.earlierRecords} earlier record${l.earlierRecords === 1 ? "" : "s"} from before it was submitted again no longer count` : ""}
          </li>
        ))}
        {labels.length === 0 ? <li className="muted">No versions.</li> : null}
      </ul>
      {tests.length === 0 ? <p className="muted">No test has been recorded.</p> : (
        <ul className="plain-list">
          {tests.map((t) => (
            <li key={t.testId} className="break">
              v{t.version} · {OUTCOME_LABEL[t.outcome as "pass" | "fail"] ?? t.outcome} on {t.testedOn} · {t.model} · by {t.testerHandle ? `@${t.testerHandle}` : "a tester"} · recorded {formatDateTime(t.createdAt)}{recordNote(t.isCurrent)}
              {t.notes ? <><br />{t.notes}</> : null}
            </li>
          ))}
        </ul>
      )}
      {canRecord ? options.map((option) => (
        <form key={option.revisionId} action={recordTestAction} className="form decision">
          {options.length > 1 ? <h3>Record a test for v{option.version}</h3> : null}
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="promptId" value={promptId} />
          <input type="hidden" name="target" value={option.revisionId} />
          <input type="hidden" name="submittedAt" value={option.submittedAt!.toISOString()} />
          <label className="field"><span>Model tested (up to {MODEL_MAX} characters)</span><input type="text" name="model" maxLength={MODEL_MAX} required /></label>
          <label className="field"><span>Day tested (UTC)</span><input type="date" name="testedOn" max={today} defaultValue={today} required /></label>
          <label className="field"><span>Outcome</span>
            <select name="outcome" defaultValue="pass">{TEST_OUTCOMES.map((o) => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}</select>
          </label>
          <label className="field"><span>Notes (optional, up to {NOTES_MAX} characters)</span><textarea name="notes" rows={3} maxLength={NOTES_MAX} /></label>
          <div className="actions"><SubmitButton pendingText="Recording…">Record test</SubmitButton></div>
        </form>
      )) : null}
    </>
  );
}
