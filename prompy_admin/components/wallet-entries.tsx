import { formatDateTime, formatMoney } from "@/lib/format";
import type { WalletEntryRow } from "@/lib/server/withdrawals";

export function WalletEntries({ entries }: { entries: WalletEntryRow[] }) {
  if (!entries.length) return <p className="muted">No ledger entry yet.</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th scope="col">When</th><th scope="col">Kind</th><th scope="col">Balance</th><th scope="col">Amount</th><th scope="col">After</th><th scope="col">Reference</th></tr></thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.entryId}>
              <td className="nowrap">{formatDateTime(e.createdAt)}</td><td>{e.kind.replaceAll("_", " ")}</td>
              <td>{e.bucket === "spend" ? "added money" : "earnings"}</td><td className="nowrap">{formatMoney(e.amountMinor, "INR")}</td>
              <td className="nowrap">{formatMoney(e.balanceAfterMinor, "INR")}</td><td className="break">{e.reference}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
