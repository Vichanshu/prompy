import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime, formatMoney } from "@/lib/format";
import { requireStaff } from "@/lib/server/auth/staff";
import { listWithdrawals } from "@/lib/server/withdrawals";
import { parseOffset, parseStatus, WITHDRAWAL_PAGE_SIZE, WITHDRAWAL_STATUSES, WITHDRAWAL_STATUS_LABEL } from "@/lib/withdrawals/rules";

export const metadata: Metadata = { title: "Withdrawals" };

export default async function WithdrawalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "wallet.view")) notFound();
  const query = await searchParams;
  const status = parseStatus(query.status);
  const offset = parseOffset(query.offset);
  const { rows, more } = await listWithdrawals(status, offset);

  return (
    <section className="page">
      <span className="eyebrow">WITHDRAWALS</span>
      <h1>Withdrawals</h1>
      <p className="muted">Creators&apos; requests, oldest first. Money is sent by hand, then recorded here.</p>
      <p>
        {WITHDRAWAL_STATUSES.map((value) => (
          <Link key={value} href={`/withdrawals?status=${value}`} className="link-button" aria-current={value === status ? "page" : undefined}>
            {WITHDRAWAL_STATUS_LABEL[value]}{" "}
          </Link>
        ))}
        <Link href="/orders/topups" className="link-button">Top-ups</Link>
      </p>
      {rows.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col">Asked</th><th scope="col">Creator</th><th scope="col">Amount</th><th scope="col">Paid to</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.withdrawalId}>
                  <td className="nowrap"><Link href={`/withdrawals/${row.withdrawalId}`}>{formatDateTime(row.requestedAt)}</Link></td>
                  <td>{row.handle ? `@${row.handle}` : (row.name ?? "deleted account")}</td>
                  <td className="nowrap">{formatMoney(row.amountMinor, "INR")}</td>
                  <td>{row.payoutMasked}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">No request has this status.</p>}
      <p>
        {offset > 0 ? <Link href={`/withdrawals?status=${status}&offset=${Math.max(0, offset - WITHDRAWAL_PAGE_SIZE)}`} className="link-button">Previous </Link> : null}
        {more ? <Link href={`/withdrawals?status=${status}&offset=${offset + WITHDRAWAL_PAGE_SIZE}`} className="link-button">Next</Link> : null}
      </p>
    </section>
  );
}
