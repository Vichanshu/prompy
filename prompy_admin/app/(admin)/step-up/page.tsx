import type { Metadata } from "next";

import { OTP, STEP_UP_SECONDS } from "@/lib/auth/policy";
import { safeNext } from "@/lib/auth/redirect";
import { requireStaff } from "@/lib/server/auth/staff";
import { StepUpForm } from "./step-up-form";

export const metadata: Metadata = { title: "Confirm it is you" };

export default async function StepUpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaff();
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : undefined);
  return (
    <section className="page-narrow">
      <span className="eyebrow">CONFIRM</span>
      <h1>Confirm it is you</h1>
      <p className="muted">
        This action needs a fresh code. We email a {OTP.digits}-digit code to your staff address. After you confirm, risky
        actions work for {STEP_UP_SECONDS / 60} minutes.
      </p>
      <StepUpForm next={next} />
    </section>
  );
}
