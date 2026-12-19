import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime, formatMoney } from "@/lib/format";
import { requireStaff } from "@/lib/server/auth/staff";
import { listTopUps } from "@/lib/server/withdrawals";
import { parseOffset, WITHDRAWAL_PAGE_SIZE } from "@/lib/withdrawals/rules";

export const metadata: Metadata = { title: "Top-ups" };

export default async function TopUpsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "wallet.view")) notFound();
  const offset = parseOffset((await searchParams).offset);
  const { rows, more } = await listTopUps(offset);

  return (
    <section className="page">
      <p><Link href="/orders" className="link-button">Back to orders</Link></p>
      <span className="eyebrow">TOP-UPS</span>
      <h1>Wallet top-ups</h1>
      <p className="muted">Money added to wallets through the gateway, newest first. Flags count second or mismatched payments in the audit log.</p>
      {rows.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col">Started</th><th scope="col">Member</th><th scope="col">Amount</th><th scope="col">State</th><th scope="col">Gateway ids</th><th scope="col">Flags</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.topupId}>
                  <td className="nowrap">{formatDateTime(row.createdAt)}</td>
                  <td>{row.userId ? <Link href={`/users/${row.userId}/wallet`}>{row.handle ? `@${row.handle}` : "wallet"}</Link> : "deleted account"}</td>
                  <td className="nowrap">{formatMoney(row.amountMinor, row.currency)}</td>
                  <td>{row.disputeLostAt ? "reversed" : row.paidAt ? `paid ${formatDateTime(row.paidAt)}` : "not paid"}</td>
                  <td className="break">{row.provider} · {row.providerOrderId ?? "-"} · {row.providerPaymentId ?? "-"}</td>
                  <td>{row.flagCount || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="muted">No top-up yet.</p>}
      <p>
        {offset > 0 ? <Link href={`/orders/topups?offset=${Math.max(0, offset - WITHDRAWAL_PAGE_SIZE)}`} className="link-button">Previous </Link> : null}
        {more ? <Link href={`/orders/topups?offset=${offset + WITHDRAWAL_PAGE_SIZE}`} className="link-button">Next</Link> : null}
      </p>
    </section>
  );
}
