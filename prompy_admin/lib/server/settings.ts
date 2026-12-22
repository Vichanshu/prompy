import "server-only";

import { db } from "@/lib/db";

import { ActionError } from "./action-core";
import { SETTING_ERRORS } from "../settings/rules";

/**
 * Reads for the Settings page (the admin views) and the one audited change (a
 * database function that checks the actor is an admin or the superadmin, refuses
 * a stale or out-of-range change and writes the audit entry). The admin role has
 * no write grant on `platform_setting`.
 */
export type SettingRow = {
  key: string; area: string; label: string; description: string; unit: string;
  value: number | null; defaultValue: number; min: number; max: number; updatedAt: Date; updatedBy: string | null;
};
type SettingSql = {
  key: string; area: string; label: string; description: string; unit: string;
  custom_value: number | null; default_value: number; min_value: number; max_value: number; updated_at: Date; updated_by_handle: string | null;
};

export async function listSettings(): Promise<SettingRow[]> {
  const rows = await db.$queryRaw<SettingSql[]>`
    SELECT "key", "area", "label", "description", "unit", "custom_value", "default_value", "min_value", "max_value", "updated_at", "updated_by_handle"
      FROM "admin_platform_setting" ORDER BY "sort_order", "key"`;
  return rows.map((r) => ({
    key: r.key, area: r.area, label: r.label, description: r.description, unit: r.unit, value: r.custom_value,
    defaultValue: r.default_value, min: r.min_value, max: r.max_value, updatedAt: r.updated_at, updatedBy: r.updated_by_handle,
  }));
}

/** The numbers the member app enforces for selling paid prompts right now (the admin's value, else the built-in default). */
export async function getPaidThresholds(): Promise<{ minStars: number; minPublished: number }> {
  const rows = await listSettings();
  const now = (key: string, fallback: number) => {
    const row = rows.find((r) => r.key === key);
    return row ? (row.value ?? row.defaultValue) : fallback;
  };
  return { minStars: now("paid_min_stars", 50), minPublished: now("paid_min_prompts", 5) };
}

export type SettingChange = { id: number; at: Date; key: string; label: string | null; before: number | null; after: number | null; by: string | null };
export async function listSettingChanges(limit = 20): Promise<SettingChange[]> {
  const rows = await db.$queryRaw<{ id: bigint; created_at: Date; key: string; label: string | null; before_value: number | null; after_value: number | null; actor_handle: string | null }[]>`
    SELECT "id", "created_at", "key", "label", "before_value", "after_value", "actor_handle"
      FROM "admin_platform_setting_history" ORDER BY "created_at" DESC, "id" DESC LIMIT ${limit}`;
  return rows.map((r) => ({ id: Number(r.id), at: r.created_at, key: r.key, label: r.label, before: r.before_value, after: r.after_value, by: r.actor_handle }));
}

/** Sets one setting (null puts it back to the built-in default). Returns the row's new `updated_at`. */
export async function setSetting(actorId: string, key: string, value: number | null, expected: Date): Promise<Date> {
  const rows = await db.$queryRaw<{ r: Date }[]>`SELECT "prompy_admin_setting_set"(${actorId}, ${key}, ${value}::integer, ${expected}::timestamptz) AS "r"`;
  if (!rows[0]) throw new ActionError("failed", SETTING_ERRORS.setting_not_found);
  return rows[0].r;
}
