import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { stepUpFresh } from "@/lib/auth/policy";
import { requireStaff } from "@/lib/server/auth/staff";
import { openPayout } from "@/lib/server/payout-open";
import { getWithdrawal, revealSealedPayout } from "@/lib/server/withdrawals";
import { isWithdrawalId } from "@/lib/withdrawals/rules";

export const metadata: Metadata = { title: "Payout details", referrer: "no-referrer" };

/** Full payout details: admins only, with a fresh code, and every view is logged. Link here with a plain <a>, never a prefetching link. */
export default async function PayoutDetailsPage({ params }: { params: Promise<{ withdrawalId: string }> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "withdrawal.act")) notFound();
  const { withdrawalId } = await params;
  if (!isWithdrawalId(withdrawalId)) notFound();
  if (!stepUpFresh(new Date(), staff.stepUpAt)) redirect(`/step-up?next=${encodeURIComponent(`/withdrawals/${withdrawalId}/details`)}`);
  const request = await getWithdrawal(withdrawalId);
  if (!request?.userId || request.userId === staff.prompyUserId) notFound();
  const { ownerId, sealed } = await revealSealedPayout(staff.prompyUserId, withdrawalId);
  const details = openPayout(sealed, ownerId);

  return (
    <section className="page-narrow">
      <p><Link href={`/withdrawals/${withdrawalId}`} className="link-button">Back to the request</Link></p>
      <span className="eyebrow">PAYOUT DETAILS</span>
      <h1>Send the money here</h1>
      {details ? (
        <ul className="plain-list">
          <li>Name: {details.holderName}</li>
          <li>Mobile: {details.phone}</li>
          {details.method === "bank" ? (
            <>
              <li>Account number: {details.accountNumber}</li>
              <li>IFSC: {details.ifsc}</li>
            </>
          ) : <li>UPI ID: {details.upiId}</li>}
        </ul>
      ) : <p role="alert" className="form-error">These details could not be read. Check PAYOUT_PRIVATE_KEY on this website.</p>}
      <p className="muted">This view was written to the audit log.</p>
    </section>
  );
}
