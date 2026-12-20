/**
 * Rules for the overview dashboard (issue #52): which sections a role sees, the UTC day
 * windows, the wording of shares and waits, and the links behind each tile. Pure, so tests
 * need no database. A number is shown only when it was counted; an empty denominator
 * reads "n/a", never 0%.
 */
import { can } from "../auth/permissions";
import type { StaffRole } from "../auth/roles";

export type Sections = { content: boolean; reports: boolean; users: boolean; search: boolean; cron: boolean; commerce: boolean };

/** Reviewers see content and reports; admins also see users, search, jobs and commerce. */
export const sectionsFor = (role: StaffRole): Sections => ({
  content: can(role, "prompt.view"),
  reports: can(role, "prompt.view"),
  users: can(role, "user.view"),
  search: can(role, "search.operate"),
  cron: can(role, "jobs.view"),
  commerce: can(role, "commerce.view"),
});

export const LOGIN_METHODS = ["credential", "google", "github"] as const;
export const METHOD_LABEL: Record<(typeof LOGIN_METHODS)[number], string> = { credential: "Email and password", google: "Google", github: "GitHub" };

/** "show samples" is on only for samples=1. */
export const parseSamples = (params: Record<string, string | string[] | undefined>): boolean => (Array.isArray(params.samples) ? params.samples[0] : params.samples) === "1";

/** Start of the UTC day `daysBack` days before `now`. */
export function utcDayStart(now: Date, daysBack: number): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysBack));
}
/** "New in the last N days" counts N UTC days including today. */
export const windowStart = (now: Date, days: number): Date => utcDayStart(now, days - 1);
export const dayText = (date: Date): string => date.toISOString().slice(0, 10);

/** A share as a whole percent, or "n/a" when nothing was counted. */
export function share(part: number, whole: number): string {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return "n/a";
  return `${Math.round((Math.min(part, whole) / whole) * 100)}%`;
}

/** How long the oldest item has waited, in plain words. */
export function waitText(oldest: Date | null, now: Date): string {
  if (!oldest) return "nothing waiting";
  const minutes = Math.max(0, Math.floor((now.getTime() - oldest.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} days ${hours % 24} h`;
}

/** Bar width for a count against the largest count in its group, 0 to 100. */
export const barWidth = (count: number, max: number): number => (max > 0 && count > 0 ? Math.max(2, Math.round((count / max) * 100)) : 0);

const query = (pairs: [string, string | null][]): string => {
  const q = new URLSearchParams();
  for (const [key, value] of pairs) if (value) q.set(key, value);
  const text = q.toString();
  return text ? `?${text}` : "";
};

/** The list behind each tile. Prompt links hide samples unless the toggle is on, so the list matches the number. */
export const links = {
  users: (extra: [string, string][] = []) => `/users${query(extra)}`,
  newUsers: (now: Date, days: number) => `/users${query([["from", dayText(windowStart(now, days))]])}`,
  prompts: (status: string | null, samples: boolean) => `/prompts${query([["status", status], ["seed", samples ? null : "no"]])}`,
  review: () => "/review",
  reports: () => "/reports",
  search: (job: "pending" | "failed") => `/search${query([["tab", "jobs"], ["job", job]])}`,
  jobs: () => "/jobs",
  /** `paidFrom` is the first UTC day of the window, so the list uses the same paid_at boundary as the tile. */
  orders: (status: string | null = null, paidFrom: string | null = null, env: "live" | null = null) => `/orders${query([["status", status], ["env", env], ["paidFrom", paidFrom]])}`,
};

/** The toggle's address: flips samples and keeps nothing else. */
export const samplesToggle = (on: boolean): string => (on ? "/" : "/?samples=1");
