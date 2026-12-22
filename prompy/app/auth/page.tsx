import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { authFeatures } from "@/lib/auth/features";
import { safeRedirect } from "@/lib/auth/redirect";
import { getSession } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

type Search = Promise<{ next?: string | string[]; error?: string | string[] }>;

const errors: Record<string, string> = {
  account_not_linked:
    "An account with this email already exists. Sign in with your password, then link this provider from settings.",
  email_not_found:
    "The provider did not share an email address with Prompy. On GitHub, make your email visible or verified and try again.",
  unable_to_link_account: "We could not link that account.",
};

export default async function AuthPage({ searchParams }: { searchParams: Search }) {
  const query = await searchParams;
  const next = typeof query.next === "string" ? query.next : undefined;
  const session = await getSession();
  // A session without a verified email (some social sign-ins) must verify first, not loop back to the page that asked.
  if (session) redirect(session.user.emailVerified ? safeRedirect(next) : `/auth/verify-email?next=${encodeURIComponent(safeRedirect(next))}`);
  const code = typeof query.error === "string" ? query.error : undefined;
  return (
    <AuthShell>
      {code && (
        <p role="alert" className="form-error">
          {errors[code] ?? "Social sign-in did not complete. Try again."}
        </p>
      )}
      <AuthForm mode="sign-in" next={next} googleEnabled={authFeatures().google}
        githubEnabled={authFeatures().github}
      />
    </AuthShell>
  );
}
