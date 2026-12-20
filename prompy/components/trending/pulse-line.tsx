import { SPARK_DAYS, sparkEnd, sparkPoints } from "@/lib/trending/rules";

const WIDTH = 112;
const HEIGHT = 34;

/**
 * The last fourteen days of stars as a thin line, with a dot on today. Drawn in SVG from stored
 * numbers; it carries no text of its own, so the total is read out for screen readers.
 */
export function PulseLine({ values, hot = false }: { values: number[]; hot?: boolean }) {
  if (values.length < 2) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  const end = sparkEnd(values, WIDTH, HEIGHT);
  return (
    <span className={hot ? "trend-pulse trend-pulse-hot" : "trend-pulse"}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} aria-hidden="true" focusable="false">
        <polyline className="trend-pulse-base" points={sparkPoints(values, WIDTH, HEIGHT)} pathLength={1} />
        <polyline className="trend-pulse-line" points={sparkPoints(values, WIDTH, HEIGHT)} pathLength={1} />
        <circle className="trend-pulse-ring" cx={end.x} cy={end.y} r={5} />
        <circle className="trend-pulse-dot" cx={end.x} cy={end.y} r={2.6} />
      </svg>
      <span className="sr-only">
        {total} {total === 1 ? "star" : "stars"} in the last {SPARK_DAYS} days
      </span>
    </span>
  );
}
