import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { countLines, STATE_LABEL, TRIGGER_LABEL } from "@/lib/jobs/rules";
import { requireStaff } from "@/lib/server/auth/staff";
import { getRun } from "@/lib/server/jobs";

export const metadata: Metadata = { title: "Run", referrer: "no-referrer" };

const UUID = /^[0-9a-f-]{36}$/i;

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "jobs.view")) notFound();
  const { runId } = await params;
  if (!UUID.test(runId)) notFound();
  const run = await getRun(runId);
  if (!run) notFound();
  const state = Object.hasOwn(STATE_LABEL, run.state) ? STATE_LABEL[run.state as keyof typeof STATE_LABEL] : run.state;
  const trigger = Object.hasOwn(TRIGGER_LABEL, run.trigger) ? TRIGGER_LABEL[run.trigger as keyof typeof TRIGGER_LABEL] : run.trigger;
  const lines = countLines(run.counts);

  return (
    <section className="page">
      <p><Link href="/jobs" className="link-button">Back to jobs</Link></p>
      <span className="eyebrow">RUN</span>
      <h1>{run.jobName}: {state}</h1>
      <p className="muted">{trigger} · started {formatDateTime(run.startedAt)}{run.finishedAt ? ` · took ${(run.durationMs / 1000).toFixed(1)} s` : ""}</p>
      {run.state === "did_not_finish" ? <p className="form-error">This run started but never reported a finish. It was most likely stopped by the host&apos;s time limit.</p> : null}
      {run.error ? <p role="alert" className="form-error">Failed: {run.error}</p> : null}
      <h2>What it did</h2>
      {lines.length ? <ul className="plain-list">{lines.map((line) => <li key={line}>{line}</li>)}</ul> : <p className="muted">No counts were recorded.</p>}
    </section>
  );
}
