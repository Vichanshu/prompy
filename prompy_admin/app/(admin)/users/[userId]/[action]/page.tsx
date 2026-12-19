import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { messageFor } from "@/lib/review/decision";
import { hasFreshCode, requireStaff } from "@/lib/server/auth/staff";
import { STAFF_ERRORS } from "@/lib/server/auth/staff-admin";
import { getBanVersion, getUser } from "@/lib/server/users";
import { availableActions, REASON_MAX } from "@/lib/users/actions";
import { banLabel } from "@/lib/users/filters";
import { banAction, signOutAction, unbanAction } from "../../actions";
import { SubmitButton } from "@/components/submit-button";

export const metadata: Metadata = { title: "Confirm", referrer: "no-referrer" };

const ID = /^[\w-]{1,64}$/;
const PAGES = ["ban", "unban", "sign-out"] as const;
type Page = (typeof PAGES)[number];

export default async function ConfirmPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string; action: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const staff = await requireStaff();
  const { userId, action } = await params;
  if (!ID.test(userId) || !(PAGES as readonly string[]).includes(action)) notFound();
  const page = action as Page;
  if (!can(staff.role, page === "sign-out" ? "user.sign_out" : "user.ban")) notFound();

  const user = await getUser(userId);
  if (!user) notFound();
  const available = availableActions({ userId: staff.prompyUserId, role: staff.role }, { userId: user.userId, role: user.role, banned: user.banned, bannedNow: user.bannedNow, hasProfile: !!user.handle, isOfficial: user.isOfficial });
  const allowed = page === "ban" ? available.ban : page === "unban" ? available.unban : available.signOut;
  const error = messageFor((await searchParams).error, STAFF_ERRORS);
  const fresh = hasFreshCode(staff);
  const banVersion = page === "unban" && allowed ? await getBanVersion(staff.prompyUserId, user.userId) : null;
  const here = `/users/${user.userId}/${page}`;
  const who = `${user.displayName ?? user.name}${user.handle ? ` (@${user.handle})` : ""}`;

  return (
    <section className="page review">
      <p><Link href={`/users/${user.userId}`} className="link-button">Back to the user</Link></p>
      <span className="eyebrow">{page === "ban" ? "BAN" : page === "unban" ? "UNBAN" : "SIGN OUT"}</span>
      <h1>{page === "ban" ? "Ban" : page === "unban" ? "Unban" : "Sign out everywhere:"} {who}</h1>
      <p className="muted">{user.email} · {banLabel(user.banned, user.bannedNow, user.banExpires)}</p>
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {!fresh ? (
        <p className="form-notice">
          This needs a fresh code. <Link href={`/step-up?next=${encodeURIComponent(here)}`}>Confirm with an emailed code</Link> first; what you typed here is not kept.
        </p>
      ) : null}
      {!allowed ? <p className="form-error">This action is not available for this account.</p> : null}

      {allowed && page === "ban" ? (
        <>
          <h2>What happens</h2>
          <ul className="plain-list">
            <li>Their {user.activeSessions} active session{user.activeSessions === 1 ? "" : "s"} end now.</li>
            <li>They cannot sign in. They see a fixed message, not your reason.</li>
            <li>Their prompts ({user.promptsPublished} published of {user.promptsTotal}) are unlisted while the ban lasts. Nothing is deleted.</li>
            <li>No email is sent to them. The reason stays with staff and in the audit log.</li>
          </ul>
          <form action={banAction} className="form decision">
            <input type="hidden" name="target" value={user.userId} />
            <label className="field">
              <span>Reason (required, up to {REASON_MAX} characters)</span>
              <textarea name="reason" rows={3} maxLength={REASON_MAX} required />
            </label>
            <label className="field">
              <span>How long</span>
              <select name="duration" defaultValue="7">
                <option value="permanent">Permanent</option>
                <option value="1">1 day</option>
                <option value="7">7 days</option>
                <option value="30">30 days</option>
                <option value="date">Until a date (UTC, up to a year)</option>
              </select>
            </label>
            <label className="field">
              <span>End date, if you chose a date</span>
              <input type="date" name="until" />
            </label>
            <label className="check">
              <input type="checkbox" name="confirm" value="yes" required /> I understand the effects above.
            </label>
            <SubmitButton className="button danger" disabled={!fresh}>Ban this account</SubmitButton>
          </form>
        </>
      ) : null}

      {allowed && page === "unban" ? (
        <>
          <h2>What happens</h2>
          <ul className="plain-list">
            <li>They can sign in again. Their prompts are listed again under the usual rules.</li>
            <li>The ban reason and end date are cleared from the account and kept in the audit log.</li>
          </ul>
          <form action={unbanAction} className="form decision">
            <input type="hidden" name="target" value={user.userId} />
            <input type="hidden" name="banVersion" value={banVersion ?? ""} />
            <label className="field">
              <span>Note (optional, up to {REASON_MAX} characters)</span>
              <textarea name="note" rows={3} maxLength={REASON_MAX} />
            </label>
            <SubmitButton disabled={!fresh}>Unban this account</SubmitButton>
          </form>
        </>
      ) : null}

      {allowed && page === "sign-out" ? (
        <>
          <h2>What happens</h2>
          <ul className="plain-list">
            <li>Their {user.activeSessions} active session{user.activeSessions === 1 ? "" : "s"} end now on every device.</li>
            {user.bannedNow ? (
              <li>This account is banned, and signing it out does not lift the ban. They still cannot sign in until the ban ends or you unban them.</li>
            ) : (
              <li>They can sign in again straight away. Nothing else changes.</li>
            )}
          </ul>
          <form action={signOutAction} className="form decision">
            <input type="hidden" name="target" value={user.userId} />
            <label className="field">
              <span>Reason (optional, up to {REASON_MAX} characters)</span>
              <textarea name="reason" rows={2} maxLength={REASON_MAX} />
            </label>
            <label className="check">
              <input type="checkbox" name="confirm" value="yes" required /> Sign them out everywhere.
            </label>
            <SubmitButton className="button danger" disabled={!fresh}>Sign out everywhere</SubmitButton>
          </form>
        </>
      ) : null}
    </section>
  );
}
