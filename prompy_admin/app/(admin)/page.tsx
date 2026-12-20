import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Bar } from "@/components/bar";
import { UsageBar } from "@/components/usage-bar";
import { can } from "@/lib/auth/permissions";
import { formatDateTime, formatMoney } from "@/lib/format";
import { MISSED_AFTER_HOURS, missedState } from "@/lib/jobs/rules";
import { barWidth, LOGIN_METHODS, links, METHOD_LABEL, parseSamples, samplesToggle, sectionsFor, share, waitText, windowStart } from "@/lib/overview/rules";
import { dayText } from "@/lib/labels/rules";
import { ORDER_STATUSES, ORDER_STATUS_LABEL } from "@/lib/orders/rules";
import { STATUS_FILTERS, STATUS_LABEL } from "@/lib/prompts/filters";
import { requireStaff } from "@/lib/server/auth/staff";
import { jobSummary } from "@/lib/server/jobs";
import { contentTiles, reportTiles, searchTiles, userTiles } from "@/lib/server/overview";
import { orderTiles } from "@/lib/server/orders";
import { openWithdrawalCount } from "@/lib/server/withdrawals";
import { flagCount } from "@/lib/server/security";
import { getBudgetUsed } from "@/lib/server/search";

export const metadata: Metadata = { title: "Overview" };

function Tile({ label, value, note, href }: { label: string; value: string | number; note?: string; href?: string }) {
  const body = (
    <>
      <span className="tile-label">{label}</span>
      <strong className="tile-value">{value}</strong>
      {note ? <span className="muted tile-note">{note}</span> : null}
    </>
  );
  return href ? <Link href={href} className="tile">{body}</Link> : <div className="tile">{body}</div>;
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "overview.view")) notFound();
  const samples = parseSamples(await searchParams);
  const show = sectionsFor(staff.role);
  const now = new Date();
  const showSecurity = can(staff.role, "security.view");
  const [users, content, reports, search, budget, cron, orders, flags, withdrawals] = await Promise.all([
    show.users ? userTiles(now, samples) : null,
    show.content ? contentTiles(now, samples) : null,
    show.reports ? reportTiles(samples) : null,
    show.search ? searchTiles() : null,
    show.search ? getBudgetUsed() : null,
    show.cron ? jobSummary("search-index") : null,
    show.commerce ? orderTiles(windowStart(now, 30)) : null,
    showSecurity ? flagCount(staff.prompyUserId, now) : null,
    can(staff.role, "wallet.view") ? openWithdrawalCount() : null,
  ]);
  const statusMax = content ? Math.max(0, ...Object.values(content.byStatus)) : 0;
  const methodMax = users ? Math.max(0, ...Object.values(users.methods)) : 0;
  const missed = cron ? missedState(cron.lastScheduledFinished, cron.firstScheduled, now) : null;

  return (
    <section className="page">
      <span className="eyebrow">OVERVIEW</span>
      <h1>Overview</h1>
      <p className="muted">
        Counted from the database each time this page loads. {samples ? "Sample prompts and the sample account are included." : "Sample prompts and the sample account are left out."}{" "}
        <Link href={samplesToggle(samples)}>{samples ? "Hide samples" : "Show samples"}</Link>
      </p>

      {users ? (
        <>
          <h2>Users</h2>
          <div className="tiles">
            <Tile label="Members" value={users.total} href={links.users()} />
            <Tile label="New in 7 days" value={users.new7} note="UTC days, including today" href={links.newUsers(now, 7)} />
            <Tile label="New in 30 days" value={users.new30} href={links.newUsers(now, 30)} />
            <Tile label="Email verified" value={share(users.verified, users.total)} note={`${users.verified} of ${users.total}`} href={links.users([["verified", "yes"]])} />
            <Tile label="Banned now" value={users.bannedNow} href={links.users([["ban", "now"]])} />
          </div>
          <div className="chart" aria-label="Sign-in methods">
            <p className="chart-title">How members sign in <span className="muted">(a member with two methods counts in both)</span></p>
            {LOGIN_METHODS.map((method) => (
              <Link key={method} href={links.users([["method", method]])} className="bar-row">
                <span>{METHOD_LABEL[method]}</span>
                <Bar percent={barWidth(users.methods[method], methodMax)} />
                <span className="bar-count">{users.methods[method]}</span>
              </Link>
            ))}
          </div>
        </>
      ) : null}

      {withdrawals !== null ? (
        <>
          <h2>Payouts</h2>
          <div className="tiles">
            <Tile label="Open withdrawals" value={withdrawals} note="requested or approved" href="/withdrawals" />
          </div>
        </>
      ) : null}

      {content ? (
        <>
          <h2>Content</h2>
          <div className="tiles">
            <Tile label="Waiting for review" value={content.reviewWaiting} note={`Oldest: ${waitText(content.reviewOldest, now)}`} href={links.review()} />
            <Tile label="Taken down, last 30 days" value={content.takedowns30} href={links.prompts("taken_down", samples)} />
          </div>
          <div className="chart" aria-label="Prompts by status">
            <p className="chart-title">Prompts by status</p>
            {STATUS_FILTERS.map((status) => (
              <Link key={status} href={links.prompts(status, samples)} className="bar-row">
                <span>{STATUS_LABEL[status]}</span>
                <Bar percent={barWidth(content.byStatus[status] ?? 0, statusMax)} />
                <span className="bar-count">{content.byStatus[status] ?? 0}</span>
              </Link>
            ))}
          </div>
        </>
      ) : null}

      {reports ? (
        <>
          <h2>Reports</h2>
          <div className="tiles">
            <Tile label="Open reports" value={reports.open} note={reports.open ? `Oldest: ${waitText(reports.oldestOpen, now)}` : "none open"} href={links.reports()} />
          </div>
          {reports.everFiled === 0 ? <p className="muted">No report has been filed yet. Reports open for members with issue #17.</p> : null}
        </>
      ) : null}

      {search ? (
        <>
          <h2>Search and jobs</h2>
          <div className="tiles">
            <Tile label="Embedding backlog" value={search.backlog} note="waiting or running" href={links.search("pending")} />
            <Tile label="Failed embedding jobs" value={search.failed} href={links.search("failed")} />
            {missed && cron ? (
              <Tile
                label="Last scheduled run"
                value={cron.lastScheduledFinished ? formatDateTime(cron.lastScheduledFinished) : "none yet"}
                note={missed.state === "missed" ? `Missed: nothing finished in ${MISSED_AFTER_HOURS} hours` : cron.latest ? `Latest run: ${cron.latest.state.replaceAll("_", " ")}` : "Nothing recorded yet"}
                href={links.jobs()}
              />
            ) : null}
          </div>
          {missed?.state === "missed" ? <p role="status" className="badge badge-red">Scheduled run missed</p> : null}
          {budget !== null ? <UsageBar used={budget} label="Embedding budget today" now={now} /> : null}
          <p className="muted">Search numbers cover every prompt, samples included, because they share one queue.</p>
        </>
      ) : null}

      {flags !== null ? (
        <>
          <h2>Security</h2>
          <div className="tiles">
            <Tile label="Security flags" value={flags} note={flags ? "things to look at" : "nothing flagged"} href="/security" />
          </div>
        </>
      ) : null}

      {orders ? (
        <>
          <h2>Commerce</h2>
          {orders.total === 0 ? (
            <div className="tiles"><Tile label="Orders and revenue" value="Payments are not live yet" note={orders.tests ? `${orders.tests} test order${orders.tests === 1 ? "" : "s"}, not counted` : "no orders"} href={links.orders()} /></div>
          ) : (
            <>
              <div className="tiles">
                <Tile label="Orders" value={orders.total} note="live ones, every status" href={links.orders(null, null, "live")} />
                <Tile label="Paid, last 30 days" value={orders.paid30} note={orders.revenue30.length ? orders.revenue30.map((r) => formatMoney(r.amountMinor, r.currency)).join(" · ") : "no revenue"} href={links.orders("paid", dayText(windowStart(now, 30)), "live")} />
                <Tile label="Revenue, all time" value={orders.revenueAll.length ? orders.revenueAll.map((r) => formatMoney(r.amountMinor, r.currency)).join(" · ") : "none"} note="paid live orders only" href={links.orders("paid", null, "live")} />
                <Tile label="Active access" value={orders.activeAccess} note={orders.revokedAccess ? `${orders.revokedAccess} revoked` : "none revoked"} href={links.orders(null, null, "live")} />
              </div>
              <p className="muted">{ORDER_STATUSES.map((status) => `${ORDER_STATUS_LABEL[status]} ${orders.byStatus[status] ?? 0}`).join(" · ")}{orders.tests ? ` · plus ${orders.tests} test order${orders.tests === 1 ? "" : "s"}, not counted` : ""}</p>
            </>
          )}
        </>
      ) : null}
    </section>
  );
}
