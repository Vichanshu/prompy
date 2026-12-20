import { barWidth } from "@/lib/overview/rules";

const WIDTH = 720;
const HEIGHT = 140;

/**
 * One column per UTC day, with the same numbers in a table underneath for exact reading and screen
 * readers. A day whose value is null was not measured: no column, and the table says so.
 */
export function TrendChart({ title, unit, points, additive = true }: {
  title: string; unit: string; points: { day: string; value: number | null }[];
  /** False for numbers that cannot be added up, such as percentiles. */
  additive?: boolean;
}) {
  const known = points.flatMap((p) => (p.value === null ? [] : [p.value]));
  const max = Math.max(0, ...known);
  const total = known.reduce((sum, value) => sum + value, 0);
  const unmeasured = points.length - known.length;
  const step = WIDTH / Math.max(1, points.length);
  const gap = step > 6 ? 2 : step > 3 ? 1 : 0;
  return (
    <figure className="chart trend">
      <figcaption className="chart-title">{title}</figcaption>
      {known.length === 0 ? (
        <p className="muted">Not available: no day of this range was measured.</p>
      ) : total === 0 ? (
        <p className="muted">0 {unit} on every {unmeasured ? "measured day" : "day of this range"}.</p>
      ) : (
        <>
          <p className="muted trend-scale">Highest day: {max}{unmeasured ? `. ${unmeasured} days without a column were not measured` : ""}</p>
          <svg className="trend-plot" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={additive ? `${title}: ${total} ${unit} in total, highest day ${max}` : `${title}: highest day ${max} ${unit}`}>
            {points.map((p, i) => {
              if (p.value === null) return null;
              const height = (barWidth(p.value, max) / 100) * HEIGHT;
              return (
                <rect key={p.day} className="trend-bar" x={i * step + gap / 2} y={HEIGHT - height} width={step - gap} height={height}>
                  <title>{`${p.day}: ${p.value}`}</title>
                </rect>
              );
            })}
          </svg>
          <p className="trend-axis muted"><span>{points[0].day}</span><span>{points[points.length - 1].day}</span></p>
        </>
      )}
      <details>
        <summary>Show as a table</summary>
        <div className="table-wrap trend-table">
          <table className="table">
            <thead><tr><th scope="col">Day (UTC)</th><th scope="col">{title}</th></tr></thead>
            <tbody>{points.map((p) => <tr key={p.day}><td>{p.day}</td><td>{p.value ?? "Not available"}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
