import type { Metadata } from "next";
import { connection } from "next/server";
import { PayoutForm } from "@/components/wallet/payout-form";
import { TopUpForm } from "@/components/wallet/top-up-form";
import { requireSession } from "@/lib/auth/session";
import { formatPrice } from "@/lib/config";
import { getActivePayments } from "@/lib/payments/registry";
import { recentEntries } from "@/lib/server/wallet/history";
import { getBalances } from "@/lib/server/wallet/ledger";
import { getPayoutSummary } from "@/lib/server/wallet/payout";
import { payoutKey } from "@/lib/server/wallet/payout-crypto";

export const metadata: Metadata = { title: "Wallet", robots: { index: false } };

const KIND_LABELS: Record<string, string> = {
  topup: "Money added",
  purchase: "Prompt bought",
  sale: "Prompt sold",
  chargeback: "Payment reversed",
  withdrawal_hold: "Withdrawal requested",
  withdrawal_release: "Withdrawal returned",
  adjustment: "Adjustment",
};

export default async function WalletPage() {
  await connection();
  const session = await requireSession("/wallet");
  const [balances, entries, payout] = await Promise.all([
    getBalances(session.user.id),
    recentEntries(session.user.id),
    getPayoutSummary(session.user.id),
  ]);
  // Asked for only once there is something to withdraw.
  const showPayout = payoutKey() !== null && (balances.earningsMinor > 0 || payout !== null);
  const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

  return (
    <main className="site-shell standard-page checkout-page">
      <span className="eyebrow">YOUR WALLET</span>
      <h1>
        {formatPrice(balances.spendMinor + balances.earningsMinor)}
        <em>.</em>
      </h1>
      <p>
        Added by you: {formatPrice(balances.spendMinor)}. Earned from sales: {formatPrice(balances.earningsMinor)}.
      </p>
      {getActivePayments() ? <TopUpForm /> : <p>Top-ups are not open yet.</p>}
      {showPayout && (
        <>
          <h2>Payout details</h2>
          <p>Where your earnings are sent. Withdrawals are not open yet.</p>
          <PayoutForm saved={payout?.masked ?? null} />
        </>
      )}
      <h2>Recent activity</h2>
      {entries.length === 0 ? (
        <p>Nothing yet.</p>
      ) : (
        <ul>
          {entries.map((entry) => (
            <li key={entry.id}>
              {day.format(entry.createdAt)}: {KIND_LABELS[entry.kind] ?? entry.kind},{" "}
              {entry.amountMinor > 0 ? "+" : "−"}
              {formatPrice(Math.abs(entry.amountMinor))}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
