import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requireSession } from "@/lib/auth/session";
import { formatPrice } from "@/lib/config";
import { HttpError } from "@/lib/server/http-error";
import { confirmTopUp, getTopUp } from "@/lib/server/wallet/topup";
import type { TopUpView } from "@/lib/wallet/topup";
import { TrackView } from "@/components/analytics/track-page";

export const metadata: Metadata = { title: "Your top-up", robots: { index: false } };

type Props = { params: Promise<{ topUpId: string }> };

/**
 * Where the buyer lands after paying. Nothing in the URL is trusted: the server
 * asks the provider what was paid for this user's own top-up. Reloading checks again.
 */
export default async function TopUpPage({ params }: Props) {
  const { topUpId } = await params;
  await connection();
  const session = await requireSession(`/wallet/topup/${topUpId}`);

  let topUp: TopUpView;
  try {
    topUp = await getTopUp(session.user.id, topUpId);
    if (!topUp.credited) topUp = await confirmTopUp(session.user.id, topUpId).catch(() => topUp);
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) notFound();
    throw error;
  }
  const amount = formatPrice(topUp.amountMinor);

  return (
    <>
      <TrackView />
      <main className="site-shell standard-page checkout-page">
        <span className="eyebrow">YOUR TOP-UP</span>
        <h1>
          {topUp.reversed ? "Payment reversed" : topUp.credited ? "Money added" : "Checking your payment"}
          <em>.</em>
        </h1>
        <p role="status">
          {topUp.reversed
            ? `The payment of ${amount} was reversed by your bank, so it is not in your balance.`
            : topUp.credited
              ? `${amount} is now in your wallet.`
              : `We have not received confirmation of ${amount} yet. If you paid, it is added automatically.`}
        </p>
        {!topUp.credited && !topUp.reversed && (
          // A plain link on purpose: it reloads the page, which asks the provider again.
          <a href={`/wallet/topup/${topUp.topUpId}`} className="button button-outline">
            Check again
          </a>
        )}{" "}
        <Link href="/wallet" className="button button-dark">
          Go to your wallet
        </Link>
      </main>
    </>
  );
}
