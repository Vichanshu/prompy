import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ModerationPage } from "@/components/moderation-page";
import { auth, isAdminUser } from "@/lib/auth";

export default async function Page() {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    redirect("/auth?next=%2Fmoderation");
  }
  if (!isAdminUser(session.user)) {
    return (
      <main className="site-shell standard-page">
        <div className="page-heading compact">
          <span className="eyebrow">ACCOUNT / ACCESS</span>
          <h1>
            Admin access required<em>.</em>
          </h1>
          <p>Your account does not have permission to access moderation.</p>
        </div>
      </main>
    );
  }

  return <ModerationPage />;
}
