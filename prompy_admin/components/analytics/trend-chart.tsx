import { barWidth } from "@/lib/overview/rules";

const WIDTH = 720;
const HEIGHT = 140;

/** One column per UTC day, with the same numbers in a table underneath for exact reading and screen readers. */
export function TrendChart({ title, unit, points }: { title: string; unit: string; points: { day: string; value: number }[] }) {
  const max = Math.max(0, ...points.map((p) => p.value));
  const total = points.reduce((sum, p) => sum + p.value, 0);
  const step = WIDTH / Math.max(1, points.length);
  const gap = step > 6 ? 2 : step > 3 ? 1 : 0;
  return (
    <figure className="chart trend">
      <figcaption className="chart-title">{title}</figcaption>
      {total === 0 ? (
        <p className="muted">0 {unit} on every day of this range.</p>
      ) : (
        <>
          <p className="muted trend-scale">Highest day: {max}</p>
          <svg className="trend-plot" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={`${title}: ${total} ${unit} in total, highest day ${max}`}>
            {points.map((p, i) => {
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
            <tbody>{points.map((p) => <tr key={p.day}><td>{p.day}</td><td>{p.value}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
