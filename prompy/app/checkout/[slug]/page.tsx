import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { requireSession } from "@/lib/auth/session";
import { BuyButton } from "@/components/wallet/buy-button";
import { formatPrice } from "@/lib/config";
import { getActivePayments } from "@/lib/payments/registry";
import { getPromptDetail } from "@/lib/server/prompt-detail";
import { getBalances } from "@/lib/server/wallet/ledger";
import { planPurchase } from "@/lib/wallet/rules";
import { TrackView } from "@/components/analytics/track-page";

type Props = { params: Promise<{ slug: string }> };

/**
 * Where "Unlock prompt" leads. It shows only public listing fields. People who
 * can already read the prompt (its owner, a buyer) go straight back to it.
 *
 * Purchases are paid from the wallet (lib/server/wallet/purchase.ts). With too
 * little balance the page points to the wallet to add money. When payments are
 * not configured it says so plainly, with no button.
 */
export const metadata: Metadata = { title: "Checkout · Prompy" };

export default async function CheckoutPage({ params }: Props) {
  const { slug } = await params;
  await connection();
  const session = await requireSession(`/checkout/${slug}`);
  const detail = await getPromptDetail(slug, session.user.id);
  if (!detail || detail.access !== "paid" || detail.priceMinor === null) notFound();
  if (!detail.locked) redirect(`/prompt/${detail.slug}`);

  const price = formatPrice(detail.priceMinor, detail.currency ?? undefined);
  const paymentsOpen = getActivePayments() !== null;
  const balances = await getBalances(session.user.id);
  const balance = balances.spendMinor + balances.earningsMinor;
  const enough = planPurchase(balances, detail.priceMinor) !== null;
  return (
    <>
      <TrackView />
      <main className="site-shell standard-page checkout-page">
        <Link href={`/prompt/${detail.slug}`} className="back-link">
          <ArrowLeft size={16} /> Back to the prompt
        </Link>
        <div className="checkout-grid">
          <section>
            <span className="eyebrow">UNLOCK A PAID PROMPT</span>
            <h1>
              Unlock {detail.title}
              <em>.</em>
            </h1>
            <p>
              A purchase unlocks the full prompt for every model listed, including later approved updates, for
              your own use.
            </p>
            {paymentsOpen && enough ? (
              <BuyButton promptId={detail.id} priceMinor={detail.priceMinor} priceLabel={price} promptSlug={detail.slug} />
            ) : paymentsOpen ? (
              <div className="pay-box">
                <p>
                  Your wallet has {formatPrice(balance)}. Add at least {formatPrice(detail.priceMinor - balance)} more to buy
                  this prompt.
                </p>
                <Link href="/wallet" className="button button-dark">
                  Add money
                </Link>
                <p className="pay-note">Purchases are final: Prompy does not offer refunds.</p>
              </div>
            ) : (
              <>
                <div className="notice-panel">
                  <LockKeyhole size={23} />
                  <div>
                    <h2>Purchases are not open yet</h2>
                    <p>
                      No payment is collected and this page does not unlock the prompt. Access is given only after a
                      payment is confirmed on our server, once payments launch.
                    </p>
                  </div>
                </div>
                <Link href="/explore?access=free" className="button button-dark">
                  Explore free prompts
                </Link>
              </>
            )}
          </section>
          <aside className="checkout-summary">
            <span className="eyebrow">ORDER PREVIEW</span>
            <h2>{detail.title}</h2>
            {detail.lockedPreview && <p>{detail.lockedPreview}</p>}
            <div>
              <span>Prompt version {detail.revision}</span>
              <b>{price}</b>
            </div>
            <div>
              <span>Paid from your wallet</span>
              <b>{paymentsOpen ? price : "Not available"}</b>
            </div>
            <small>Purchases are final: Prompy does not offer refunds.</small>
          </aside>
        </div>
      </main>
    </>
  );
}
