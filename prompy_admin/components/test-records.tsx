import { formatDateTime } from "@/lib/format";
import { dayText, labelText, MODEL_MAX, NOTES_MAX, OUTCOME_LABEL, testableState, TEST_OUTCOMES } from "@/lib/labels/rules";
import type { RevisionLabels, TestRecord } from "@/lib/server/tests";
import { recordTestAction } from "@/app/(admin)/prompts/test-actions";

/**
 * The labels and test records of one prompt, with the form to add a record. `revisions`
 * are the versions that can be tested now; a single one is fixed, several give a choice.
 * Records have no edit or delete: the form says a wrong one is corrected by a new record.
 */
export function TestRecords({ promptId, back, labels, tests, canRecord, selectedRevisionId }: {
  promptId: string; back: "prompt" | "review"; labels: RevisionLabels[]; tests: TestRecord[]; canRecord: boolean; selectedRevisionId?: string;
}) {
  const options = labels.filter((l) => testableState(l.state) && (!selectedRevisionId || l.revisionId === selectedRevisionId));
  const today = dayText(new Date());
  return (
    <>
      <h2>Labels and test records</h2>
      <p className="muted">Reviewed comes from an approving decision. Tested needs a pass with a model and a day; a newer fail for the same model takes it away. Test records cannot be edited.</p>
      <ul className="plain-list">
        {labels.map((l) => <li key={l.revisionId}>v{l.version}: {labelText(l)}{l.passes + l.fails ? ` (${l.passes} passed, ${l.fails} failed)` : ""}</li>)}
        {labels.length === 0 ? <li className="muted">No versions.</li> : null}
      </ul>
      {tests.length === 0 ? <p className="muted">No test has been recorded.</p> : (
        <ul className="plain-list">
          {tests.map((t) => (
            <li key={t.testId} className="break">
              v{t.version} · {OUTCOME_LABEL[t.outcome as "pass" | "fail"] ?? t.outcome} on {t.testedOn} · {t.model} · by {t.testerHandle ? `@${t.testerHandle}` : "a tester"} · recorded {formatDateTime(t.createdAt)}
              {t.notes ? <><br />{t.notes}</> : null}
            </li>
          ))}
        </ul>
      )}
      {canRecord && options.length ? (
        <form action={recordTestAction} className="form decision">
          <input type="hidden" name="back" value={back} />
          <input type="hidden" name="promptId" value={promptId} />
          {options.length === 1 ? <input type="hidden" name="target" value={options[0].revisionId} /> : (
            <label className="field"><span>Version</span>
              <select name="target" defaultValue={options[0].revisionId}>{options.map((o) => <option key={o.revisionId} value={o.revisionId}>v{o.version} ({o.state})</option>)}</select>
            </label>
          )}
          <label className="field"><span>Model tested (up to {MODEL_MAX} characters)</span><input type="text" name="model" maxLength={MODEL_MAX} required /></label>
          <label className="field"><span>Day tested (UTC)</span><input type="date" name="testedOn" max={today} defaultValue={today} required /></label>
          <label className="field"><span>Outcome</span>
            <select name="outcome" defaultValue="pass">{TEST_OUTCOMES.map((o) => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}</select>
          </label>
          <label className="field"><span>Notes (optional, up to {NOTES_MAX} characters)</span><textarea name="notes" rows={3} maxLength={NOTES_MAX} /></label>
          <div className="actions"><button type="submit" className="button">Record test</button></div>
        </form>
      ) : null}
    </>
  );
}
