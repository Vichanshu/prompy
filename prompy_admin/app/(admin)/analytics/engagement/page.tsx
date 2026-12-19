import type { Metadata } from "next";

import { Metric } from "@/components/analytics/metric";
import { TrafficPage, type SearchParams } from "@/components/analytics/page-frame";
import { Breakdown, CountMetric, Trend } from "@/components/analytics/traffic";
import { DEFINITIONS } from "@/lib/analytics/definitions";
import { breakdown, cohorts, latest, rate, series, sum } from "@/lib/analytics/totals";

export const metadata: Metadata = { title: "Engagement" };

const METRICS = ["sign_ins", "signups", "active_members_1", "active_members_7", "active_members_30", "returning_members",
  "activation_members", "activated_members", "retention_members", "retained_members"];
const METHOD: Record<string, string> = { email: "Email and password", google: "Google", github: "GitHub" };

export default function EngagementPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <TrafficPage path="/analytics/engagement" title="Engagement" searchParams={searchParams} metrics={METRICS}>
      {(rows, range) => {
        const eligible = sum(series(rows, range, "activation_members"));
        const activation = rate(sum(series(rows, range, "activated_members")), eligible);
        const groups = cohorts(rows, range);
        const weeks = Math.max(0, ...groups.map((group) => group.members.length));
        return (
          <>
            <div className="tiles">
              <CountMetric label="Sign-ins" rows={rows} range={range} metric="sign_ins" definition={DEFINITIONS.signIns} />
              <CountMetric label="Active members a day" rows={rows} range={range} metric="active_members_1" average definition={DEFINITIONS.activeDay} />
              <Metric label="Active in 7 days" value={latest(series(rows, range, "active_members_7"))} note="On the last measured day" definition={DEFINITIONS.activeWeek} />
              <Metric label="Active in 30 days" value={latest(series(rows, range, "active_members_30"))} note="On the last measured day" definition={DEFINITIONS.activeMonth} />
              <CountMetric label="Returning members a day" rows={rows} range={range} metric="returning_members" average definition={DEFINITIONS.returning} />
            </div>
            <Trend title="Active members per day" unit="active members" rows={rows} range={range} metric="active_members_1" />
            <Trend title="Sign-ins per day" unit="sign-ins" rows={rows} range={range} metric="sign_ins" />
            <Breakdown title="Sign-ins by method" items={breakdown(rows, range, "sign_ins", "method")} name={(l) => METHOD[l] ?? l} />

            <h2>From sign-up to activation</h2>
            <div className="tiles">
              <CountMetric label="New accounts" rows={rows} range={range} metric="signups" definition={DEFINITIONS.signups} />
              <Metric label="First week over" value={eligible} note="Verified accounts whose 7 days ended in this range" definition={DEFINITIONS.activation} />
              <Metric label="Activated" value={activation?.value ?? null} note={activation?.note ?? "No account has finished its first week"} definition={DEFINITIONS.activation} />
            </div>

            <h2>Weekly retention</h2>
            <p className="muted">{DEFINITIONS.retention}</p>
            {groups.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th scope="col">Signed up in the week of</th>{Array.from({ length: weeks }, (_, i) => <th key={i} scope="col">Week {i}</th>)}</tr>
                  </thead>
                  <tbody>
                    {groups.map((group) => (
                      <tr key={group.week}>
                        <th scope="row">{group.week}</th>
                        {Array.from({ length: weeks }, (_, i) => {
                          const share = rate(group.retained[i] ?? null, group.members[i] ?? null);
                          return <td key={i}>{share ? `${share.value} (${share.note})` : "Not available"}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="muted">No weekly group has been measured in this range. Groups are counted each Sunday.</p>}
          </>
        );
      }}
    </TrafficPage>
  );
}
