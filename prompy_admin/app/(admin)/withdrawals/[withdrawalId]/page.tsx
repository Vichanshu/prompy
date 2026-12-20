import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";

import { SubmitButton } from "@/components/submit-button";
import { WalletEntries } from "@/components/wallet-entries";
import { auditHref } from "@/lib/audit/filters";
import { can } from "@/lib/auth/permissions";
import { formatDateTime, formatMoney } from "@/lib/format";
import { messageFor } from "@/lib/review/decision";
import { requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getDisputeFlags, getWallet, getWithdrawal } from "@/lib/server/withdrawals";
import { DRAFT_COOKIE, isWithdrawalId, readDraft, WITHDRAWAL_NOTICES, WITHDRAWAL_STATUS_LABEL } from "@/lib/withdrawals/rules";

import { approveWithdrawalAction, payWithdrawalAction, rejectWithdrawalAction } from "../actions";

export const metadata: Metadata = { title: "Withdrawal", referrer: "no-referrer" };

export default async function WithdrawalPage({ params, searchParams }: { params: Promise<{ withdrawalId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "wallet.view")) notFound();
  const { withdrawalId } = await params;
  if (!isWithdrawalId(withdrawalId)) notFound();
  const request = await getWithdrawal(withdrawalId);
  if (!request) notFound();
  const [wallet, flags] = request.userId ? await Promise.all([getWallet(request.userId), getDisputeFlags(request.userId)]) : [null, null];
  const draft = readDraft((await cookies()).get(DRAFT_COOKIE)?.value, request.withdrawalId);
  const query = await searchParams;
  const notice = messageFor(query.notice, WITHDRAWAL_NOTICES);
  const error = messageFor(query.error, STAFF_ERRORS);
  const own = request.userId === staff.prompyUserId;
  const actable = can(staff.role, "withdrawal.act") && !!request.userId;
  const open = request.status === "requested" || request.status === "approved";
  const hidden = (
    <>
      <input type="hidden" name="target" value={request.withdrawalId} />
      <input type="hidden" name="expected" value={request.updatedAt.toISOString()} />
      <label><input type="checkbox" name="confirm" value="yes" required /> I checked this request</label>
    </>
  );

  return (
    <section className="page review">
      <p><Link href="/withdrawals" className="link-button">Back to withdrawals</Link></p>
      <span className="eyebrow">WITHDRAWAL · {WITHDRAWAL_STATUS_LABEL[request.status].toUpperCase()}</span>
      <h1>{formatMoney(request.amountMinor, "INR")}</h1>
      <p className="muted">Asked {formatDateTime(request.requestedAt)}</p>
      {notice ? <p role="status" className="form-notice">{notice}</p> : null}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {request.banned ? <p role="alert" className="form-error">This account is banned.</p> : null}
      {wallet && wallet.spendMinor < 0 ? <p role="alert" className="form-error">A payment of this creator was reversed: they owe {formatMoney(-wallet.spendMinor, "INR")}.</p> : null}

      {flags ? (
        <p role="alert" className="form-error">
          {flags.sales} of this creator&apos;s sales ({formatMoney(flags.earningsMinor, "INR")}) came from {flags.buyers} buyer{flags.buyers === 1 ? "" : "s"} with a reversed payment. Check before you send money.
        </p>
      ) : null}

      <ul className="plain-list">
        <li>Creator: {request.userId ? <Link href={`/users/${request.userId}`}>{request.handle ? `@${request.handle}` : (request.name ?? "member page")}</Link> : "the account was deleted"}</li>
        <li>Paid to: {request.payoutMasked}</li>
        {request.rejectReason ? <li>Rejected: {request.rejectReason}</li> : null}
        {request.paidAt ? <li>Paid {formatDateTime(request.paidAt)} · reference <span className="break">{request.transferReference}</span></li> : null}
      </ul>

      {own ? <p className="muted">This is your own request. What you do here is marked as your own in the audit log.</p> : null}
      {actable ? <p><a href={`/withdrawals/${request.withdrawalId}/details`} className="link-button">Show full payout details…</a></p> : null}

      {actable && request.status === "requested" ? (
        <form action={approveWithdrawalAction}>
          <h2>Approve</h2>
          {hidden}
          <SubmitButton>Approve</SubmitButton>
        </form>
      ) : null}
      {actable && request.status === "approved" ? (
        <form action={payWithdrawalAction}>
          <h2>Mark as paid</h2>
          <p className="muted">Send the money by bank or UPI first. This cannot be undone.</p>
          <label>Transfer reference <input name="reference" required minLength={6} maxLength={64} autoComplete="off" defaultValue={draft.reference} /></label>
          {hidden}
          <SubmitButton>Mark as paid</SubmitButton>
        </form>
      ) : null}
      {actable && open ? (
        <form action={rejectWithdrawalAction}>
          <h2>Reject</h2>
          <label>Reason, shown to the creator <input name="reason" required minLength={3} maxLength={500} defaultValue={draft.reason} /></label>
          {request.status === "approved" ? <label><input type="checkbox" name="unsent" value="yes" required /> No money has been sent for this request</label> : null}
          {hidden}
          <SubmitButton>Reject and return the money</SubmitButton>
        </form>
      ) : null}

      {wallet ? (
        <>
          <h2>Wallet</h2>
          <p>Earnings {formatMoney(wallet.earningsMinor, "INR")} · added money {formatMoney(wallet.spendMinor, "INR")}</p>
          <WalletEntries entries={wallet.entries} />
        </>
      ) : null}

      <h2>Audit trail</h2>
      <p><Link href={auditHref("withdrawal", request.withdrawalId)}>Actions staff took on this request</Link></p>
    </section>
  );
}
