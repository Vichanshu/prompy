import Link from "next/link";

import { Bar } from "@/components/bar";
import type { Range } from "@/lib/analytics/range";
import { breakdown, rate, type TotalRow } from "@/lib/analytics/totals";
import { barWidth } from "@/lib/overview/rules";
import type { PublicPrompt } from "@/lib/server/traffic";

const SHOWN = 10;

/** The top public prompts of one metric, each with its share of viewers who copied and starred it. */
export function PromptRanking({ title, rows, range, metric, names }: { title: string; rows: TotalRow[]; range: Range; metric: string; names: Map<string, PublicPrompt> }) {
  const top = breakdown(rows, range, metric, "prompt").filter((item) => names.has(item.label)).slice(0, SHOWN);
  const counts = (name: string) => new Map(breakdown(rows, range, name, "prompt").map((item) => [item.label, item.total]));
  const viewers = counts("prompt_viewers");
  const copied = counts("prompt_viewers_copied");
  const starred = counts("prompt_viewers_starred");
  return (
    <div className="chart">
      <p className="chart-title">{title}</p>
      {top.length ? top.map((item) => {
        const seen = viewers.get(item.label) ?? null;
        const copy = rate(copied.get(item.label) ?? 0, seen);
        const star = rate(starred.get(item.label) ?? 0, seen);
        return (
          <Link key={item.label} href={`/prompts/${item.label}`} prefetch={false} className="bar-row">
            <span className="break">
              {names.get(item.label)!.title}
              {copy && star ? <span className="muted"> ({copy.note} viewers copied, {star.note} starred)</span> : null}
            </span>
            <Bar percent={barWidth(item.total, top[0].total)} />
            <span className="bar-count">{item.total}</span>
          </Link>
        );
      }) : <p className="muted">Nothing counted for a public prompt in this range.</p>}
    </div>
  );
}
