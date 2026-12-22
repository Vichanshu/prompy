import type { db as Db } from "@/lib/db";

/**
 * Sets one platform setting for a test and forgets what the app cached, so the next read sees it.
 * Returns a function that puts the stored value back. Tests use this instead of the retired
 * PAID_MIN_* environment variables.
 */
export async function setTestSetting(db: typeof Db, key: string, value: number | null): Promise<() => Promise<void>> {
  const { resetSettingsCache } = await import("@/lib/server/settings");
  const [before] = await db.$queryRaw<{ value: number | null }[]>`SELECT "value" FROM "platform_setting" WHERE "key" = ${key}`;
  if (!before) throw new Error(`no such setting: ${key}`);
  await db.$executeRaw`UPDATE "platform_setting" SET "value" = ${value}::integer WHERE "key" = ${key}`;
  resetSettingsCache();
  return async () => {
    await db.$executeRaw`UPDATE "platform_setting" SET "value" = ${before.value}::integer WHERE "key" = ${key}`;
    resetSettingsCache();
  };
}
