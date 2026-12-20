import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { WalletEntries } from "@/components/wallet-entries";
import { can } from "@/lib/auth/permissions";
import { formatMoney } from "@/lib/format";
import { requireStaff } from "@/lib/server/auth/staff";
import { getWallet } from "@/lib/server/withdrawals";

export const metadata: Metadata = { title: "Wallet", referrer: "no-referrer" };

export default async function UserWalletPage({ params }: { params: Promise<{ userId: string }> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "wallet.view")) notFound();
  const { userId } = await params;
  if (!/^[\w-]{1,64}$/.test(userId)) notFound();
  const wallet = await getWallet(userId);

  return (
    <section className="page">
      <p><Link href={`/users/${userId}`} className="link-button">Back to the user</Link></p>
      <span className="eyebrow">WALLET</span>
      <h1>{formatMoney(wallet.spendMinor + wallet.earningsMinor, "INR")}</h1>
      <p className="muted">Added money {formatMoney(wallet.spendMinor, "INR")} · earnings {formatMoney(wallet.earningsMinor, "INR")}</p>
      {wallet.spendMinor < 0 ? <p role="alert" className="form-error">Negative: a top-up was reversed after it was spent.</p> : null}
      <WalletEntries entries={wallet.entries} />
    </section>
  );
}
