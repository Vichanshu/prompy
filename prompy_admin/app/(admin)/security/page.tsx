import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { actionLabel } from "@/lib/audit/labels";
import { auditHref } from "@/lib/audit/filters";
import { can } from "@/lib/auth/permissions";
import { ROLE_LABELS, isStaffRole } from "@/lib/auth/roles";
import { formatDateTime } from "@/lib/format";
import { barWidth } from "@/lib/overview/rules";
import { messageFor } from "@/lib/review/decision";
import {
  attentionLabel, BURST_BASELINE_DAYS, BURST_FACTOR, BURST_MIN, canRevokeStaffSessions, FAILURES_MIN, IP_CLUSTER_MIN, IP_CLUSTER_WINDOW_HOURS,
  MANY_SESSIONS_MIN, SECURITY_NOTICES, SIGN_IN_COLUMNS, SIGN_IN_DAYS, SIGNUP_DAYS,
} from "@/lib/security/rules";
import { lockoutAlertsConfigured } from "@/lib/server/auth/alerts";
import { hasFreshCode, requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { ipClusters, manySessions, recentChanges, signInAttention, signInCounts, signups, staffSessions } from "@/lib/server/security";
import { revokeStaffSessionsAction } from "./actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Security", referrer: "no-referrer" };

const browser = (agent: string | null) => (agent ? (agent.length > 70 ? `${agent.slice(0, 70)}…` : agent) : "-");

export default async function SecurityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "security.view")) notFound();
  const query = await searchParams;
  const now = new Date();
  const [counts, attention, sessions, changes, days, clusters, many] = await Promise.all([
    signInCounts(now), signInAttention(staff.prompyUserId), staffSessions(), recentChanges(30), signups(now), ipClusters(now), manySessions(),
  ]);
  const notice = messageFor(query.notice, SECURITY_NOTICES);
  const error = messageFor(query.error, STAFF_ERRORS);
  const fresh = hasFreshCode(staff);
  const alertsOn = lockoutAlertsConfigured();
  const dayMax = Math.max(0, ...days.map((d) => d.count));
  const bursts = days.filter((d) => d.burst);

  return (
    <section className="page">
      <span className="eyebrow">SECURITY</span>
      <h1>Security</h1>
      <p className="muted">
        Signals counted from the database on each load. They are hints for a person to look at, never automatic actions. Addresses and browsers are shown to admins only.
      </p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      <p className="muted">
        Lockout alerts by email: <strong>{alertsOn ? "on" : "off"}</strong>.{" "}
        {alertsOn ? "When repeated wrong passwords lock a staff login, the other admins get one email (at most one per person per hour). Wrong-code lockouts are not emailed; they show below." : "No email provider is configured, so no alert is sent. Lockouts still show below."}
      </p>

      <h2>Staff sign-in, last {SIGN_IN_DAYS} days</h2>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th scope="col">Day (UTC)</th>{SIGN_IN_COLUMNS.map(([type, label]) => <th key={type} scope="col">{label}</th>)}</tr></thead>
          <tbody>
            {[...counts.days].reverse().map((day) => (
              <tr key={day}><td className="nowrap">{day}</td>{SIGN_IN_COLUMNS.map(([type]) => <td key={type}>{counts.perDay[day]?.[type] ?? 0}</td>)}</tr>
            ))}
            <tr><th scope="row">Total</th>{SIGN_IN_COLUMNS.map(([type]) => <td key={type}><strong>{counts.byType[type] ?? 0}</strong></td>)}</tr>
          </tbody>
        </table>
      </div>
      <p><Link href="/audit?tab=sign-in">Every sign-in event, with filters</Link></p>

      <h2>Needs a look</h2>
      {attention.length ? (
        <ul className="plain-list">
          {attention.map((a) => (
            <li key={`${a.adminUserId}-${a.reason}-${a.ip ?? ""}`}>
              <strong>{a.person}</strong> · {attentionLabel(a.reason)}{a.ip ? ` (${a.ip})` : ""} · {a.events} time{a.events === 1 ? "" : "s"} · last {formatDateTime(a.lastAt)}
            </li>
          ))}
        </ul>
      ) : <p className="muted">Nothing stands out: no lockouts, no {FAILURES_MIN} or more wrong attempts and no new addresses in the last {SIGN_IN_DAYS} days.</p>}

      <h2>Active staff sessions</h2>
      {!fresh ? (
        <p className="form-notice">
          Signing someone out needs a fresh code. <Link href={`/step-up?next=${encodeURIComponent("/security")}`}>Confirm with an emailed code</Link> first.
        </p>
      ) : null}
      <p className="muted">Admins can sign reviewers out everywhere. Only the superadmin can sign an admin out. Nobody can sign out the superadmin or themselves here.</p>
      {sessions.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Started</th><th scope="col">Last used</th><th scope="col">Expires</th><th scope="col">Address</th><th scope="col">Browser</th><th scope="col"><span className="sr-only">Sign out</span></th></tr></thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.sessionId}>
                  <td>{s.name}</td>
                  <td>{isStaffRole(s.role) ? ROLE_LABELS[s.role] : s.role}</td>
                  <td className="nowrap">{formatDateTime(s.createdAt)}</td><td className="nowrap">{formatDateTime(s.lastSeenAt)}</td><td className="nowrap">{formatDateTime(s.expiresAt)}</td>
                  <td>{s.ip ?? "-"}</td><td className="break">{browser(s.userAgent)}</td>
                  <td>
                    {can(staff.role, "security.revoke_sessions") && canRevokeStaffSessions(staff.role, { role: s.role, isSelf: s.prompyUserId === staff.prompyUserId }) ? (
                      <form action={revokeStaffSessionsAction}>
                        <input type="hidden" name="target" value={s.prompyUserId} />
                        <SubmitButton className="link-button" disabled={!fresh}>Sign out everywhere</SubmitButton>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">No staff session is open.</p>}

      <h2>Recent account and staff changes</h2>
      {changes.length ? (
        <ul className="plain-list">
          {changes.map((c) => (
            <li key={c.changeId} className="break">
              {formatDateTime(c.at)} · {c.actorName ? `@${c.actorName}` : "someone"} · {actionLabel(c.action)}
              {c.targetName ? ` · ${c.targetName}` : ""}{" "}
              <Link href={auditHref(c.targetType, c.targetId)} prefetch={false}>Audit trail</Link>
            </li>
          ))}
        </ul>
      ) : <p className="muted">No ban, role change, sign-out or access revoke in the last 90 days.</p>}

      <h2>Member sign-ups, last {SIGNUP_DAYS} days</h2>
      <p className="muted">
        A day is flagged when it has at least {BURST_MIN} sign-ups and at least {BURST_FACTOR} times the usual (the median of the {BURST_BASELINE_DAYS} days before it). UTC days. Sample accounts are left out.
      </p>
      {bursts.length ? <p role="status" className="badge badge-red">{bursts.length} burst day{bursts.length === 1 ? "" : "s"}: {bursts.map((b) => b.day).join(", ")}</p> : <p className="muted">No burst in this period.</p>}
      <div className="chart" aria-label="Sign-ups per day">
        {[...days].reverse().map((d) => (
          <div key={d.day} className="bar-row">
            <span>{d.day}{d.burst ? " · burst" : ""}</span>
            <span className="bar-track"><span className="bar-fill" style={{ width: `${barWidth(d.count, dayMax)}%` }} /></span>
            <span className="bar-count">{d.count}</span>
          </div>
        ))}
      </div>

      <h2>Many accounts from one address</h2>
      <p className="muted">
        {IP_CLUSTER_MIN} or more different accounts opened a session from the same address within {IP_CLUSTER_WINDOW_HOURS} hours, in the last 7 days. A campus, office or shared network looks the same, so check before acting.
      </p>
      {clusters.length ? (
        <ul className="plain-list">
          {clusters.map((c) => (
            <li key={c.ip} className="break"><strong>{c.ip}</strong> · {c.accounts} accounts · latest {formatDateTime(c.lastAt)} · {c.handles.map((h) => `@${h}`).join(", ")}</li>
          ))}
        </ul>
      ) : <p className="muted">No address crosses that line.</p>}

      <h2>Accounts with many active sessions</h2>
      <p className="muted">{MANY_SESSIONS_MIN} or more active sessions on one account.</p>
      {many.length ? (
        <ul className="plain-list">
          {many.map((m) => (
            <li key={m.userId}><Link href={`/users/${m.userId}`} prefetch={false}>{m.handle ? `@${m.handle}` : "member"}</Link> · {m.sessions} active sessions</li>
          ))}
        </ul>
      ) : <p className="muted">No account has that many.</p>}
    </section>
  );
}
