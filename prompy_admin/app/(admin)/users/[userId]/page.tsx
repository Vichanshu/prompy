import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { auditHref } from "@/lib/audit/filters";
import { can } from "@/lib/auth/permissions";
import { formatDateTime, formatMoney } from "@/lib/format";
import { entitlementLabel, orderStatusLabel } from "@/lib/orders/rules";
import { requireStaff } from "@/lib/server/auth/staff";
import { getUser, getUserParts, LIST_CAP, recordUserView } from "@/lib/server/users";
import { messageFor } from "@/lib/review/decision";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { availableActions, USER_NOTICES } from "@/lib/users/actions";
import { banLabel, initials } from "@/lib/users/filters";
import { getPaidThresholds } from "@/lib/server/settings";
import { paidPublishing } from "@/lib/users/eligibility";
import { getEligibility } from "@/lib/server/withdrawals";
import { setOfficialAction } from "../actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "User", referrer: "no-referrer" };

const STATUSES = ["draft", "submitted", "changes_requested", "published", "rejected", "archived", "staff_takedown"] as const;
const STATUS_LABEL: Record<string, string> = {
  draft: "Draft", submitted: "Waiting for review", changes_requested: "Changes requested", published: "Published",
  rejected: "Rejected", archived: "Archived by owner", staff_takedown: "Taken down by staff",
};
const UUID_OR_ID = /^[\w-]{1,64}$/;

export default async function UserPage({ params, searchParams }: { params: Promise<{ userId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "user.view")) notFound();
  const { userId } = await params;
  if (!UUID_OR_ID.test(userId)) notFound();

  const user = await getUser(userId);
  if (!user) notFound();
  // Opening this page shows an email, IP addresses and purchases, so it is written to the audit log first.
  await recordUserView(staff.prompyUserId, userId);
  const [parts, eligibility, thresholds] = await Promise.all([getUserParts(userId), getEligibility(userId), getPaidThresholds()]);
  const paid = paidPublishing(eligibility, thresholds);
  const showNetwork = can(staff.role, "user.view_network");
  const query = await searchParams;
  const notice = messageFor(query.notice, USER_NOTICES);
  const error = messageFor(query.error, STAFF_ERRORS);
  const available = availableActions({ userId: staff.prompyUserId, role: staff.role }, { userId: user.userId, role: user.role, banned: user.banned, bannedNow: user.bannedNow, hasProfile: !!user.handle, isOfficial: user.isOfficial });
  const counts = new Map(parts.promptCounts.map((row) => [row.status, row.count]));
  const knownTotal = STATUSES.reduce((sum, status) => sum + (counts.get(status) ?? 0), 0);

  return (
    <section className="page review">
      <p><Link href="/users" className="link-button">Back to users</Link></p>
      <span className="eyebrow">USER</span>
      <h1><span aria-hidden="true" className="initials">{initials(user.displayName ?? user.name)}</span> {user.displayName ?? user.name}</h1>
      <p className="muted">
        {user.handle ? `@${user.handle} · ` : ""}{user.userId}
        {user.isOfficial ? " · official account" : ""}
      </p>

      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      <h2>Money</h2>
      {can(staff.role, "wallet.view") ? <p><Link href={`/users/${user.userId}/wallet`}>Wallet and ledger</Link></p> : null}
      <p>
        Paid publishing: {eligibility.stars} stars from others on public prompts, {eligibility.publishedFree} approved free prompts.
        <span className="muted"> {paid.allowed ? "Qualifies" : "Does not qualify yet"}: needs {paid.minStars} stars or {paid.minPublished} prompts.</span>
      </p>

      <h2>Account</h2>
      <dl className="facts">
        <div><dt>Name</dt><dd>{user.name}</dd></div>
        <div><dt>Email</dt><dd>{user.email} ({user.emailVerified ? "verified" : "not verified"})</dd></div>
        <div><dt>Signed up</dt><dd>{formatDateTime(user.createdAt)}</dd></div>
        <div><dt>App role</dt><dd>{user.role}</dd></div>
        <div><dt>Ban</dt><dd>{banLabel(user.banned, user.bannedNow, user.banExpires)}{user.banReason ? ` · reason: ${user.banReason}` : ""}</dd></div>
        <div><dt>Active sessions</dt><dd>{user.activeSessions}</dd></div>
      </dl>

      <h2>Actions</h2>
      <p>
        {available.ban ? <Link href={`/users/${user.userId}/ban`} className="button danger">Ban</Link> : null}{" "}
        {available.unban ? <Link href={`/users/${user.userId}/unban`} className="button">Unban</Link> : null}{" "}
        {available.signOut ? <Link href={`/users/${user.userId}/sign-out`} className="button">Sign out everywhere</Link> : null}
        {!available.ban && !available.unban && !available.signOut ? <span className="muted">No account actions are available for this person.</span> : null}
      </p>
      {available.setOfficial ? (
        <form action={setOfficialAction} className="form-inline">
          <input type="hidden" name="target" value={user.userId} />
          <input type="hidden" name="official" value={user.isOfficial ? "false" : "true"} />
          <SubmitButton className="link-button">{user.isOfficial ? "Remove the official mark" : "Mark as an official account"}</SubmitButton>
          <span className="muted"> (needs a fresh emailed code)</span>
        </form>
      ) : null}
      {user.role.includes("reviewer") || user.role.includes("admin") || user.role.includes("superadmin") ? (
        <p className="muted">This is a staff account. Roles are changed on the Staff page by the superadmin.</p>
      ) : null}

      <h2>How they sign in</h2>
      {parts.methods.length === 0 ? <p className="muted">No login method is linked.</p> : (
        <ul className="plain-list">
          {parts.methods.map((method, index) => (
            <li key={`${method.provider}-${index}`}>
              {method.provider === "credential" ? "Email and password" : method.provider}
              {" · linked "}{formatDateTime(method.linkedAt)}
              {method.provider === "credential" ? (method.hasPassword ? " · password set" : " · no password set") : ""}
            </li>
          ))}
        </ul>
      )}

      <h2>Sessions</h2>
      {parts.sessions.length === 0 ? <p className="muted">No sessions.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Last used</th><th scope="col">State</th>
                {showNetwork ? <><th scope="col">Address</th><th scope="col">Browser</th></> : null}
              </tr>
            </thead>
            <tbody>
              {parts.sessions.map((session, index) => (
                <tr key={index}>
                  <td className="nowrap">{formatDateTime(session.updatedAt)}</td>
                  <td>{session.active ? "Active" : "Expired"}{session.impersonated ? " (staff impersonation)" : ""}</td>
                  {showNetwork ? <><td>{session.ip ?? "-"}</td><td className="break">{session.userAgent ?? "-"}</td></> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Profile and follows</h2>
      <p>{user.followerCount} followers · {user.followingCount} following · {user.starsGiven} stars given · {parts.reportsFiled} reports filed · {parts.reportsAgainst} reports about their prompts</p>
      <div className="two-up">
        <FollowList title="Followers" rows={parts.followers} total={user.followerCount} />
        <FollowList title="Following" rows={parts.following} total={user.followingCount} />
      </div>

      <h2>Prompts</h2>
      <p>
        {STATUSES.map((status) => `${STATUS_LABEL[status]}: ${counts.get(status) ?? 0}`).join(" · ")}
        {knownTotal !== user.promptsTotal ? ` · other: ${user.promptsTotal - knownTotal}` : ""}
      </p>
      {parts.prompts.length === 0 ? <p className="muted">No prompts.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th scope="col">Prompt</th><th scope="col">Status</th><th scope="col">Access</th><th scope="col">Stars</th><th scope="col">Created</th></tr>
            </thead>
            <tbody>
              {parts.prompts.map((prompt) => (
                <tr key={prompt.slug}>
                  <td className="break">{prompt.title ?? prompt.slug} <span className="muted">{prompt.slug}</span></td>
                  <td>{STATUS_LABEL[prompt.staffTakedown && prompt.status === "archived" ? "staff_takedown" : prompt.status] ?? prompt.status}</td>
                  <td>{prompt.access}</td><td>{prompt.stars}</td><td className="nowrap">{formatDateTime(prompt.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {user.promptsTotal > parts.prompts.length ? <p className="muted">Showing the newest {parts.prompts.length} of {user.promptsTotal}.</p> : null}

      <h2>Purchase history</h2>
      <p>
        {user.ordersPaid} paid live order{user.ordersPaid === 1 ? "" : "s"} · {parts.activeEntitlements} active access grant{parts.activeEntitlements === 1 ? "" : "s"}
        {can(staff.role, "commerce.view") ? <> · <Link href={`/orders?buyer=${encodeURIComponent(user.userId)}`}>All of this member&apos;s orders</Link></> : null}
      </p>
      {parts.orders.length === 0 ? <p className="muted">This member has not placed an order.</p> : null}
      {parts.orders.length > 0 ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr><th scope="col">Date</th><th scope="col">Prompt</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Access</th><th scope="col"><span className="sr-only">Open</span></th></tr>
            </thead>
            <tbody>
              {parts.orders.map((order) => (
                <tr key={order.orderId}>
                  <td className="nowrap">{formatDateTime(order.createdAt)}</td><td className="break">{order.promptSlug}</td>
                  <td>{formatMoney(order.amountMinor, order.currency)}</td><td>{orderStatusLabel(order.status)}{order.test ? <span className="muted"> · test order</span> : null}</td><td>{entitlementLabel(order.entitlementStatus)}</td>
                  <td>{can(staff.role, "commerce.view") ? <Link href={`/orders/${order.orderId}`} prefetch={false}>Open</Link> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <h2>Audit trail</h2>
      <p>
        <Link href={auditHref("user", user.userId)}>Actions staff took on this account</Link>
        {" · "}
        <Link href={`/audit?actor=${encodeURIComponent(user.userId)}`}>Actions this person took as staff</Link>
      </p>
    </section>
  );
}

function FollowList({ title, rows, total }: { title: string; rows: { handle: string | null; name: string | null; at: Date }[]; total: number }) {
  return (
    <div>
      <h3>{title}</h3>
      {rows.length === 0 ? <p className="muted">None.</p> : (
        <ul className="plain-list">
          {rows.map((row, index) => (
            <li key={index}>{row.name ?? row.handle ?? "(no profile)"}{row.handle ? ` @${row.handle}` : ""}</li>
          ))}
        </ul>
      )}
      {total > rows.length ? <p className="muted">Showing the newest {LIST_CAP} of {total}.</p> : null}
    </div>
  );
}
