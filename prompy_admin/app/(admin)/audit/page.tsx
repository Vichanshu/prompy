import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { actionLabel, eventLabel, EVENT_TYPES } from "@/lib/audit/labels";
import { AUDIT_PAGE_SIZE, auditQuery, decodeAuditCursor, decodeEventCursor, encodeAuditCursor, encodeEventCursor, parseAuditFilters } from "@/lib/audit/filters";
import { describeData, summarizeData } from "@/lib/audit/redact";
import { can } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { requireStaff } from "@/lib/server/auth/staff";
import { listAudit, listAuditActions, listAuthEvents } from "@/lib/server/audit";
import { ExportForm } from "./export-form";
import { SubmitButton } from "@/components/submit-button";
import { FilterForm } from "@/components/filter-form";
import { isOwnPromptEntry } from "@/lib/audit/own";

export const metadata: Metadata = { title: "Audit log" };

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim();

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await requireStaff();
  if (!can(staff.role, "audit.own")) notFound();
  const params = await searchParams;
  const seesAll = can(staff.role, "audit.view_all");
  const signInTab = one(params.tab) === "sign-in" && seesAll;
  const filters = parseAuditFilters(params);
  const base = { actor: filters.actor, action: filters.action, targetType: filters.targetType, targetId: filters.targetId, fromText: filters.fromText, toText: filters.toText };

  return (
    <section className="page">
      <span className="eyebrow">AUDIT</span>
      <h1>Audit log</h1>
      <p className="muted">
        {seesAll ? "Everything staff and the system have done. Entries cannot be changed or deleted." : "Your own actions. Entries cannot be changed or deleted."}
      </p>
      {seesAll ? (
        <nav className="tabs" aria-label="Audit sections">
          <Link href="/audit" aria-current={signInTab ? undefined : "page"}>Actions</Link>
          <Link href="/audit?tab=sign-in" aria-current={signInTab ? "page" : undefined}>Staff sign-in</Link>
        </nav>
      ) : null}
      {signInTab ? <SignInEvents staffId={staff.prompyUserId} params={params} filters={filters} /> : <Actions staffId={staff.prompyUserId} seesAll={seesAll} canExport={can(staff.role, "audit.export")} params={params} filters={filters} base={base} />}
    </section>
  );
}

async function Actions({ staffId, seesAll, canExport, params, filters, base }: {
  staffId: string; seesAll: boolean; canExport: boolean; params: Record<string, string | string[] | undefined>;
  filters: ReturnType<typeof parseAuditFilters>; base: Parameters<typeof auditQuery>[0];
}) {
  const after = decodeAuditCursor(one(params.after));
  const [{ rows, next }, actions] = await Promise.all([listAudit(staffId, filters, after), listAuditActions(staffId)]);
  return (
    <>
      <FilterForm>
        {seesAll ? (
          <label className="field">
            <span>Who (handle or id)</span>
            <input type="text" name="actor" defaultValue={filters.actor ?? ""} maxLength={64} />
          </label>
        ) : null}
        <label className="field">
          <span>Action</span>
          <select name="action" defaultValue={filters.action ?? ""}>
            <option value="">All actions</option>
            {actions.map((name) => (
              <option key={name} value={name}>
                {actionLabel(name)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Target type</span>
          <input type="text" name="targetType" defaultValue={filters.targetType ?? ""} maxLength={40} />
        </label>
        <label className="field">
          <span>Target id</span>
          <input type="text" name="targetId" defaultValue={filters.targetId ?? ""} maxLength={80} />
        </label>
        <label className="field">
          <span>From (UTC)</span>
          <input type="date" name="from" defaultValue={filters.fromText} />
        </label>
        <label className="field">
          <span>To (UTC)</span>
          <input type="date" name="to" defaultValue={filters.toText} />
        </label>
        <SubmitButton pendingText="Loading…">
          Filter
        </SubmitButton>
      </FilterForm>

      {canExport ? (
        <ExportForm filters={{ actor: filters.actor ?? "", action: filters.action ?? "", targetType: filters.targetType ?? "", targetId: filters.targetId ?? "", from: filters.fromText, to: filters.toText }} />
      ) : null}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Who</th>
              <th scope="col">Action</th>
              <th scope="col">Target</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="nowrap">{formatDateTime(row.createdAt)}</td>
                <td>{row.actorHandle ? `@${row.actorHandle}` : row.actorName ?? "System"}</td>
                <td>{actionLabel(row.action)}{isOwnPromptEntry(row.data) ? <span className="tag-warn"> own prompt</span> : null}</td>
                <td className="break">
                  <Link href={`/audit${auditQuery({ targetType: row.targetType, targetId: row.targetId })}`} prefetch={false}>
                    {row.targetType} · {row.targetId}
                  </Link>
                </td>
                <td className="break">
                  <details>
                    <summary>{summarizeData(row.data) || "No details"}</summary>
                    <pre className="prompt-text">{describeData(row.data)}</pre>
                  </details>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="muted">
                  No entries match.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {next ? (
        <p>
          <Link href={`/audit${auditQuery(base, { after: encodeAuditCursor(next) })}`} className="link-button">
            Next {AUDIT_PAGE_SIZE}
          </Link>
        </p>
      ) : null}
    </>
  );
}

async function SignInEvents({ staffId, params, filters }: { staffId: string; params: Record<string, string | string[] | undefined>; filters: ReturnType<typeof parseAuditFilters> }) {
  const type = one(params.type);
  const eventType = type && EVENT_TYPES.includes(type) ? type : null;
  const person = one(params.person);
  const personFilter = person && person.length <= 254 && /^[\w.@+-]+$/.test(person) ? person : null;
  const after = decodeEventCursor(one(params.after));
  const { rows, next } = await listAuthEvents(staffId, { eventType, person: personFilter, from: filters.from, to: filters.to }, after);
  const keep = { fromText: filters.fromText, toText: filters.toText };
  const query = (extra: Record<string, string | undefined>) => auditQuery(keep, { tab: "sign-in", type: eventType ?? undefined, person: personFilter ?? undefined, ...extra });

  return (
    <>
      <FilterForm>
        <input type="hidden" name="tab" value="sign-in" />
        <label className="field">
          <span>Event</span>
          <select name="type" defaultValue={eventType ?? ""}>
            <option value="">All events</option>
            {EVENT_TYPES.map((name) => (
              <option key={name} value={name}>
                {eventLabel(name)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Person (login email or id)</span>
          <input type="text" name="person" defaultValue={personFilter ?? ""} maxLength={254} />
        </label>
        <label className="field">
          <span>From (UTC)</span>
          <input type="date" name="from" defaultValue={filters.fromText} />
        </label>
        <label className="field">
          <span>To (UTC)</span>
          <input type="date" name="to" defaultValue={filters.toText} />
        </label>
        <SubmitButton pendingText="Loading…">
          Filter
        </SubmitButton>
      </FilterForm>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Event</th>
              <th scope="col">Person</th>
              <th scope="col">Reason</th>
              <th scope="col">Address</th>
              <th scope="col">Browser</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="nowrap">{formatDateTime(row.occurredAt)}</td>
                <td>{eventLabel(row.eventType)}</td>
                <td>{row.person ?? (row.identifier ? `unknown login (${row.identifier})` : "-")}</td>
                <td>{row.reason ?? "-"}</td>
                <td>{row.ipAddress ?? "-"}</td>
                <td className="break">{row.userAgent ?? "-"}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="muted">
                  No events match.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {next ? (
        <p>
          <Link href={`/audit${query({ after: encodeEventCursor(next) })}`} className="link-button">
            Next {AUDIT_PAGE_SIZE}
          </Link>
        </p>
      ) : null}
    </>
  );
}
