/** The Analytics sections counted from existing records (issue #98). */
import Link from "next/link";

import { Bar } from "@/components/bar";
import { DEFINITIONS } from "@/lib/analytics/definitions";
import { changeText, durationText, fillDays, type Range } from "@/lib/analytics/range";
import { barWidth, LOGIN_METHODS, METHOD_LABEL, share } from "@/lib/overview/rules";
import type { Publishing, Reviews, Signups, Stars } from "@/lib/server/analytics";
import { Metric } from "./metric";
import { TrendChart } from "./trend-chart";

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export function SignupSection({ data, range }: { data: Signups; range: Range }) {
  const days = fillDays(range, data.days, { signups: 0, verified: 0 });
  const total = sum(days.map((d) => d.signups));
  const verified = sum(days.map((d) => d.verified));
  const max = Math.max(0, ...Object.values(data.methods));
  return (
    <>
      <div className="tiles">
        <Metric label="New accounts" value={total} note={changeText(total, data.previous)} definition={DEFINITIONS.signups} />
        <Metric label="Email verified" value={total ? share(verified, total) : null} note={total ? `${verified} of ${total}` : "No new accounts in this range"} definition={DEFINITIONS.verified} />
      </div>
      <TrendChart title="New accounts per day" unit="new accounts" points={days.map((d) => ({ day: d.day, value: d.signups }))} />
      <div className="chart">
        <p className="chart-title">How new accounts sign in</p>
        {LOGIN_METHODS.map((method) => (
          <div key={method} className="bar-row">
            <span>{METHOD_LABEL[method]}</span>
            <Bar percent={barWidth(data.methods[method], max)} />
            <span className="bar-count">{data.methods[method]}</span>
          </div>
        ))}
        <p className="muted">{DEFINITIONS.methods}</p>
      </div>
    </>
  );
}

export function PublishingSection({ data, range }: { data: Publishing; range: Range }) {
  const days = fillDays(range, data.days, { published: 0 });
  const total = sum(days.map((d) => d.published));
  return (
    <>
      <div className="tiles">
        <Metric label="Prompts published" value={total} note={changeText(total, data.previous)} definition={DEFINITIONS.published} />
        <Metric label="New creators" value={data.newCreators} note={changeText(data.newCreators, data.previousCreators)} definition={DEFINITIONS.newCreators} />
        <Metric label="Free and paid" value={`${data.free} free, ${data.paid} paid`} definition={DEFINITIONS.access} />
      </div>
      <TrendChart title="Prompts published per day" unit="prompts published" points={days.map((d) => ({ day: d.day, value: d.published }))} />
    </>
  );
}

export function ReviewSection({ data }: { data: Reviews }) {
  const total = data.approve + data.request_changes + data.reject;
  const measured = data.timed ? `${data.timed} of ${total} decisions measured` : "No decision with a known submission time";
  return (
    <div className="tiles">
      <Metric label="Decisions" value={total} note={changeText(total, data.previous)} definition={DEFINITIONS.reviews} />
      <Metric label="Approved" value={data.approve} note={`${data.request_changes} sent back for changes, ${data.reject} rejected`} definition={DEFINITIONS.reviews} />
      <Metric label="Typical time to review" value={durationText(data.medianSeconds)} note={data.timed ? `Median, ${measured}` : measured} definition={DEFINITIONS.reviewTime} />
      <Metric label="Slowest review" value={durationText(data.slowestSeconds)} note={measured} definition={DEFINITIONS.reviewTime} />
    </div>
  );
}

export function StarSection({ data, range }: { data: Stars; range: Range }) {
  const days = fillDays(range, data.days, { stars: 0 });
  const total = sum(days.map((d) => d.stars));
  return (
    <>
      <div className="tiles">
        <Metric label="Stars added" value={total} note={changeText(total, data.previous)} definition={DEFINITIONS.stars} />
      </div>
      <p className="muted">A star that a member removed disappears from past days too, because Prompy does not keep a history of removed stars.</p>
      <TrendChart title="Stars added per day" unit="stars" points={days.map((d) => ({ day: d.day, value: d.stars }))} />
      {data.prompts.length ? (
        <div className="chart">
          <p className="chart-title">Most-starred prompts in this range</p>
          {data.prompts.map((p) => (
            <Link key={p.id} href={`/prompts/${p.id}`} prefetch={false} className="bar-row">
              <span className="break">{p.title}</span>
              <Bar percent={barWidth(p.stars, data.prompts[0].stars)} />
              <span className="bar-count">{p.stars}</span>
            </Link>
          ))}
        </div>
      ) : null}
      {data.hubs.length ? (
        <div className="chart">
          <p className="chart-title">Most-starred hubs in this range</p>
          {data.hubs.map((h) => (
            <div key={h.name} className="bar-row">
              <span className="break">{h.name}</span>
              <Bar percent={barWidth(h.stars, data.hubs[0].stars)} />
              <span className="bar-count">{h.stars}</span>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
