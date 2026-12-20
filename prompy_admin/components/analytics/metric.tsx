/** One number with what it means. `value` null means it could not be measured, which never looks like 0. */
export function Metric({ label, value, note, definition }: { label: string; value: string | number | null; note?: string; definition: string }) {
  return (
    <div className={value === null ? "tile tile-unavailable" : "tile"}>
      <span className="tile-label">{label}</span>
      <strong className="tile-value">{value === null ? "Not available" : value}</strong>
      {note ? <span className="muted tile-note">{note}</span> : null}
      <details className="tile-note">
        <summary>What this counts</summary>
        <p>{definition}</p>
      </details>
    </div>
  );
}

/** For numbers that do not exist yet, with the reason. */
export function NotAvailable({ children }: { children: React.ReactNode }) {
  return <p className="notice-unavailable"><strong>Not available.</strong> {children}</p>;
}

/** For a section whose queries failed. The rest of the page still shows. */
export function LoadFailed({ what }: { what: string }) {
  return <p className="form-error" role="alert">{what} could not be loaded. This is an error, not a zero. Reload the page to try again.</p>;
}
