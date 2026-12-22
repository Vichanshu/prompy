import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { authFeatures } from "@/lib/auth/features";
import { safeRedirect } from "@/lib/auth/redirect";
import { getSession } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Create account" };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next: raw } = await searchParams;
  const next = typeof raw === "string" ? raw : undefined;
  const session = await getSession();
  if (session) redirect(session.user.emailVerified ? safeRedirect(next) : `/auth/verify-email?next=${encodeURIComponent(safeRedirect(next))}`);
  return (
    <AuthShell>
      {!authFeatures().email && (
        <p role="alert" className="form-error">
          Email delivery is not configured on this server, so email accounts are unavailable.
        </p>
      )}
      <AuthForm mode="register" next={next} googleEnabled={authFeatures().google}
        githubEnabled={authFeatures().github}
      />
    </AuthShell>
  );
}
