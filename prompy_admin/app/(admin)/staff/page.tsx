import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";

import { INVITABLE_ROLES, ROLE_LABELS } from "@/lib/auth/roles";
import { hasFreshCode, requireStaff } from "@/lib/server/auth/staff";
import { listStaff, STAFF_ERRORS, type StaffErrorKey } from "@/lib/server/auth/staff-admin";
import { changeRoleAction, inviteStaffAction, removeStaffAction, reissueInviteAction, revokeSessionsAction, setLoginDisabledAction } from "./actions";

export const metadata: Metadata = { title: "Staff" };

const NOTICES: Record<string, string> = {
  invited: "Invite sent. The link works once and expires in 24 hours.",
  role_changed: "Role changed. Their sessions were ended, so they sign in again.",
  removed: "Removed from the staff. Their login is switched off.",
  disabled: "Login switched off. They are signed out and cannot sign in.",
  enabled: "Login switched on. They sign in with their existing password.",
  signed_out: "Signed out everywhere.",
  reissued: "New invite sent. They are signed out, and the link works once for 24 hours.",
};

const dateTime = (value: Date | null) => (value ? value.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "Never");

export default async function StaffPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "staff.view")) notFound();
  const params = await searchParams;
  const members = await listStaff();
  const fresh = hasFreshCode(staff);
  const notice = typeof params.notice === "string" ? NOTICES[params.notice] : undefined;
  const errorKey = typeof params.error === "string" ? (params.error as StaffErrorKey) : undefined;
  const error = errorKey && errorKey in STAFF_ERRORS ? STAFF_ERRORS[errorKey] : undefined;

  return (
    <section className="page">
      <span className="eyebrow">SUPERADMIN</span>
      <h1>Staff</h1>
      <p className="muted">
        Only you can invite people and choose who is a reviewer or an admin. Each change needs a fresh emailed code and is
        written to the audit log.
      </p>

      {notice ? <p className="form-notice">{notice}</p> : null}
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}
      {!fresh ? (
        <p className="form-notice">
          To invite, change or remove people, <Link href="/step-up?next=/staff">confirm with an emailed code</Link> first.
        </p>
      ) : null}

      <h2>Invite someone</h2>
      <form action={inviteStaffAction} className="form form-row">
        <label className="field">
          <span>Prompy account email</span>
          <input type="email" name="email" required maxLength={254} autoComplete="off" />
        </label>
        <label className="field">
          <span>Role</span>
          <select name="role" defaultValue="reviewer">
            {INVITABLE_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="button" disabled={!fresh}>
          Send invite
        </button>
      </form>
      <p className="muted small">The person needs a Prompy account with a verified email first.</p>

      <h2>Current staff</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Email</th>
              <th scope="col">Role</th>
              <th scope="col">Status</th>
              <th scope="col">Last sign-in</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const isSelf = member.prompyUserId === staff.prompyUserId;
              const fixed = member.role === "superadmin" || isSelf;
              const status = member.disabledAt
                ? "Switched off"
                : !member.hasPassword
                  ? member.inviteExpiresAt
                    ? `Invited, until ${dateTime(member.inviteExpiresAt)}`
                    : "Invite expired"
                  : "Active";
              return (
                <tr key={member.adminUserId}>
                  <td>{member.name}</td>
                  <td>{member.email}</td>
                  <td>{member.role ? ROLE_LABELS[member.role] : "Member"}</td>
                  <td>{status}</td>
                  <td>{dateTime(member.lastSignInAt)}</td>
                  <td>
                    {fixed ? (
                      <span className="muted small">Fixed</span>
                    ) : member.disabledAt ? (
                      <div className="row-actions">
                        <form action={setLoginDisabledAction}>
                          <input type="hidden" name="target" value={member.prompyUserId} />
                          <input type="hidden" name="disabled" value="false" />
                          <button type="submit" className="link-button" disabled={!fresh}>
                            Switch on
                          </button>
                        </form>
                      </div>
                    ) : (
                      <div className="row-actions">
                        <form action={changeRoleAction}>
                          <input type="hidden" name="target" value={member.prompyUserId} />
                          <label className="sr-only" htmlFor={`role-${member.adminUserId}`}>
                            Role for {member.name}
                          </label>
                          <select id={`role-${member.adminUserId}`} name="role" defaultValue={member.role ?? "reviewer"}>
                            {INVITABLE_ROLES.map((role) => (
                              <option key={role} value={role}>
                                {ROLE_LABELS[role]}
                              </option>
                            ))}
                          </select>
                          <button type="submit" className="link-button" disabled={!fresh}>
                            Change
                          </button>
                        </form>
                        <form action={revokeSessionsAction}>
                          <input type="hidden" name="target" value={member.prompyUserId} />
                          <button type="submit" className="link-button" disabled={!fresh}>
                            Sign out everywhere
                          </button>
                        </form>
                        <form action={reissueInviteAction}>
                          <input type="hidden" name="target" value={member.prompyUserId} />
                          <button type="submit" className="link-button" disabled={!fresh}>
                            Send new invite
                          </button>
                        </form>
                        <form action={setLoginDisabledAction}>
                          <input type="hidden" name="target" value={member.prompyUserId} />
                          <input type="hidden" name="disabled" value="true" />
                          <button type="submit" className="link-button" disabled={!fresh}>
                            Switch off
                          </button>
                        </form>
                        <form action={removeStaffAction}>
                          <input type="hidden" name="target" value={member.prompyUserId} />
                          <button type="submit" className="link-button danger" disabled={!fresh}>
                            Remove
                          </button>
                        </form>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {members.length === 0 ? (
              <tr>
                <td colSpan={6} className="muted">
                  No staff logins yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
