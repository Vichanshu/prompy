import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { requireStaff } from "@/lib/server/auth/staff";
import { listUsers } from "@/lib/server/users";
import { banLabel, BAN_STATES, METHODS, parseUserFilters, ROLES, SEARCH_MAX, userQuery } from "@/lib/users/filters";
import { SubmitButton } from "@/components/submit-button";
import { FilterForm } from "@/components/filter-form";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "user.view")) notFound();
  const filters = parseUserFilters(await searchParams);
  const { rows, next } = await listUsers(filters);

  return (
    <section className="page">
      <span className="eyebrow">USERS</span>
      <h1>Users</h1>
      <p className="muted">Everyone with a Prompy account, newest first. Read-only.</p>
      <FilterForm>
        <label className="field">
          <span>Search (email, name, handle or id)</span>
          <input type="search" name="q" defaultValue={filters.q ?? ""} maxLength={SEARCH_MAX} autoComplete="off" />
        </label>
        <label className="field">
          <span>Role</span>
          <select name="role" defaultValue={filters.role ?? ""}>
            <option value="">Any</option>
            {ROLES.map((role) => (
              <option key={role} value={role}>{role}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Ban</span>
          <select name="ban" defaultValue={filters.ban ?? ""}>
            <option value="">Any</option>
            {BAN_STATES.map((state) => (
              <option key={state} value={state}>{state === "now" ? "Banned now" : state === "expired" ? "Ban expired" : "Never banned"}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Email verified</span>
          <select name="verified" defaultValue={filters.verified ?? ""}>
            <option value="">Any</option>
            <option value="yes">Verified</option>
            <option value="no">Not verified</option>
          </select>
        </label>
        <label className="field">
          <span>Login method</span>
          <select name="method" defaultValue={filters.method ?? ""}>
            <option value="">Any</option>
            {METHODS.map((method) => (
              <option key={method} value={method}>{method}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Signed up from (UTC)</span>
          <input type="date" name="from" defaultValue={filters.fromText} />
        </label>
        <label className="field">
          <span>Signed up to (UTC)</span>
          <input type="date" name="to" defaultValue={filters.toText} />
        </label>
        <label className="field">
          <span>Published prompts</span>
          <select name="published" defaultValue={filters.published ? "yes" : ""}>
            <option value="">Any</option>
            <option value="yes">Has published prompts</option>
          </select>
        </label>
        <SubmitButton pendingText="Loading…">Filter</SubmitButton>
      </FilterForm>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Email</th>
              <th scope="col">Role</th>
              <th scope="col">Status</th>
              <th scope="col">Prompts</th>
              <th scope="col">Signed up</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((user) => (
              <tr key={user.userId}>
                <td className="break">
                  <Link href={`/users/${user.userId}`} prefetch={false}>{user.displayName ?? user.name}</Link>
                  {user.handle ? <span className="muted"> @{user.handle}</span> : null}
                </td>
                <td className="break">{user.email}{user.emailVerified ? "" : " (not verified)"}</td>
                <td>{user.role}</td>
                <td>{user.banned ? banLabel(user.banned, user.bannedNow, user.banExpires) : "Active"}</td>
                <td>{user.promptsPublished} published of {user.promptsTotal}</td>
                <td className="nowrap">{formatDateTime(user.createdAt)}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr><td colSpan={6} className="muted">No users match.</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {next ? (
        <p>
          <Link href={`/users${userQuery(filters, next)}`} className="link-button">Next 50</Link>
        </p>
      ) : null}
    </section>
  );
}
