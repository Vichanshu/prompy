import Link from "next/link";

import { FilterForm } from "@/components/filter-form";
import { SubmitButton } from "@/components/submit-button";
import { PRESETS, type Range } from "@/lib/analytics/range";

export function RangePicker({ range, path, today }: { range: Range; path: string; today: string }) {
  return (
    <>
      <nav aria-label="Date range" className="tabs">
        {PRESETS.map((days) => (
          <Link key={days} href={`${path}?days=${days}`} aria-current={range.preset === days ? "page" : undefined} className="link-button">{days} days</Link>
        ))}
      </nav>
      <FilterForm key={`${range.from}:${range.to}`}>
        <label className="field"><span>From (UTC)</span><input type="date" name="from" defaultValue={range.from} max={today} required /></label>
        <label className="field"><span>To (UTC)</span><input type="date" name="to" defaultValue={range.to} max={today} required /></label>
        <SubmitButton pendingText="Loading…">Show range</SubmitButton>
      </FilterForm>
      {range.problem ? <p role="alert" className="form-error">{range.problem} Showing the last {range.days} days.</p> : null}
      <p className="muted">
        {range.from} to {range.to}, compared with {range.previous.from} to {range.previous.to}. Days start at 00:00 UTC.
        {range.includesToday ? " Today is not over yet, so the last day is still filling up." : ""}
      </p>
    </>
  );
}
