import "server-only";

import { db } from "@/lib/db";

import { toCsv, AUDIT_CSV_HEADER } from "../audit/csv";
import { AUDIT_PAGE_SIZE, EXPORT_MAX_ROWS, type AuditCursor, type AuditFilters } from "../audit/filters";

/**
 * Reads the audit log only through the database functions, which decide in SQL
 * what the asker may see: everything for an admin or superadmin, only their own
 * entries for a reviewer. These helpers never filter by role themselves.
 */
export type AuditEntry = {
  id: string;
  createdAt: Date;
  actorId: string | null;
  actorHandle: string | null;
  actorName: string | null;
  action: string;
  targetType: string;
  targetId: string;
  data: unknown;
};

type AuditSql = {
  out_id: bigint; out_created_at: Date; out_actor_id: string | null; out_actor_handle: string | null; out_actor_name: string | null;
  out_action: string; out_target_type: string; out_target_id: string; out_data: unknown;
};

export async function listAudit(actorPrompyUserId: string, filters: AuditFilters, after: AuditCursor | null): Promise<{ rows: AuditEntry[]; next: AuditCursor | null }> {
  const rows = await db.$queryRaw<AuditSql[]>`
    SELECT * FROM "prompy_admin_audit_page"(
      ${actorPrompyUserId}, ${filters.actor}::text, ${filters.action}::text, ${filters.targetType}::text, ${filters.targetId}::text,
      ${filters.from}::timestamptz, ${filters.to}::timestamptz,
      ${after ? new Date(after.at) : null}::timestamptz, ${after ? after.id : null}::bigint, ${AUDIT_PAGE_SIZE + 1})`;
  const page = rows.slice(0, AUDIT_PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    rows: page.map((row) => ({
      id: String(row.out_id), createdAt: row.out_created_at, actorId: row.out_actor_id, actorHandle: row.out_actor_handle,
      actorName: row.out_actor_name, action: row.out_action, targetType: row.out_target_type, targetId: row.out_target_id, data: row.out_data,
    })),
    next: rows.length > AUDIT_PAGE_SIZE && last ? { at: last.out_created_at.toISOString(), id: String(last.out_id) } : null,
  };
}

export async function listAuditActions(actorPrompyUserId: string): Promise<string[]> {
  const rows = await db.$queryRaw<{ out_action: string }[]>`SELECT * FROM "prompy_admin_audit_actions"(${actorPrompyUserId})`;
  return rows.map((row) => row.out_action);
}

export type AuthEventEntry = {
  id: string; occurredAt: Date; eventType: string; person: string | null; reason: string | null;
  ipAddress: string | null; userAgent: string | null; identifier: string | null;
};

export async function listAuthEvents(
  actorPrompyUserId: string,
  filters: { eventType: string | null; person: string | null; from: Date | null; to: Date | null },
  after: { at: string; id: string } | null,
): Promise<{ rows: AuthEventEntry[]; next: { at: string; id: string } | null }> {
  const rows = await db.$queryRaw<{
    out_id: string; out_occurred_at: Date; out_event_type: string; out_person: string | null; out_reason: string | null;
    out_ip_address: string | null; out_user_agent: string | null; out_identifier: string | null;
  }[]>`
    SELECT * FROM "prompy_admin_auth_events_page"(
      ${actorPrompyUserId}, ${filters.eventType}::text, ${filters.person}::text, ${filters.from}::timestamptz, ${filters.to}::timestamptz,
      ${after ? new Date(after.at) : null}::timestamptz, ${after ? after.id : null}::uuid, ${AUDIT_PAGE_SIZE + 1})`;
  const page = rows.slice(0, AUDIT_PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    rows: page.map((row) => ({
      id: row.out_id, occurredAt: row.out_occurred_at, eventType: row.out_event_type, person: row.out_person, reason: row.out_reason,
      ipAddress: row.out_ip_address, userAgent: row.out_user_agent, identifier: row.out_identifier,
    })),
    next: rows.length > AUDIT_PAGE_SIZE && last ? { at: last.out_occurred_at.toISOString(), id: last.out_id } : null,
  };
}

/** Largest CSV (in characters) we will hand out. The database already cuts the details column, so this is a backstop. */
export const EXPORT_MAX_CHARS = 3_000_000;

/**
 * The filtered log as CSV text. The database function writes the audit.export
 * entry in the same statement that selects the rows. Admins only (checked there).
 */
export async function exportAudit(actorPrompyUserId: string, filters: AuditFilters): Promise<{ csv: string; rows: number } | null> {
  const rows = await db.$queryRaw<{
    out_created_at: Date; out_actor_handle: string | null; out_actor_name: string | null; out_action: string;
    out_target_type: string; out_target_id: string; out_data: string;
  }[]>`
    SELECT * FROM "prompy_admin_audit_export"(
      ${actorPrompyUserId}, ${filters.actor}::text, ${filters.action}::text, ${filters.targetType}::text, ${filters.targetId}::text,
      ${filters.from}::timestamptz, ${filters.to}::timestamptz, ${EXPORT_MAX_ROWS})`;
  const csv = toCsv(AUDIT_CSV_HEADER, rows.map((row) => [row.out_created_at, row.out_actor_handle, row.out_actor_name, row.out_action, row.out_target_type, row.out_target_id, row.out_data]));
  return csv.length > EXPORT_MAX_CHARS ? null : { csv, rows: rows.length };
}
