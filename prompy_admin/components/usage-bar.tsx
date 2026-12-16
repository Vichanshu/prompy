import { barColor, budgetText, levelFor, untilReset, usedPercent } from "@/lib/search/budget";

/**
 * A usage bar like the ones in AI apps: it fills as the day's allowance is used and
 * moves from green through amber into deepening reds as it nears full. The meaning is
 * never colour alone: the percentage is written out and screen readers get a progress bar.
 */
export function UsageBar({ used, label, now }: { used: number; label: string; now: Date }) {
  const percent = usedPercent(used);
  const level = levelFor(percent);
  const { summary, warning } = budgetText(used);
  return (
    <div className={`usage usage-${level}`}>
      <div className="usage-head">
        <strong>{label}</strong>
        <span className="muted">resets at 00:00 UTC, in {untilReset(now)}</span>
      </div>
      <div className="usage-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} aria-valuetext={summary}>
        <div className="usage-fill" style={{ width: `${percent}%`, backgroundColor: barColor(percent) }} />
      </div>
      <p className="usage-text">{summary}. These are estimates counted by the app, not the provider&apos;s own figures.</p>
      {warning ? <p role="status" className="usage-warning">{warning}</p> : null}
    </div>
  );
}
