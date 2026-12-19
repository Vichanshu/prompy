/**
 * The reports queue through the same server code the pages call, against a Neon TEST
 * branch (never production). Run: DATABASE_URL=<test branch> npm run test:db
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import pg from "pg";

process.env.ADMIN_AUTH_SECRET = "test-secret-".padEnd(48, "x");
process.env.ADMIN_URL = "http://localhost:3100";
process.env.ADMIN_DB_ENVIRONMENT = "test";

const url = process.env.DATABASE_URL;
if (!url || /ep-curly-mode/.test(url) || /ep-curly-mode/.test(process.env.FIXTURE_DATABASE_URL ?? "")) throw new Error("Set DATABASE_URL to a Neon TEST branch.");

const { db } = await import("@/lib/db");
const reports = await import("@/lib/server/reports");
const { parseReportFilters, reportErrorKey, REPORT_PAGE_SIZE } = await import("@/lib/reports/rules");

const pool = new pg.Pool({ connectionString: process.env.FIXTURE_DATABASE_URL ?? url, max: 3 });
const tag = `rq${Date.now().toString(36)}`;
const U = { owner: `${tag}-owner`, reviewer: `${tag}-rev`, admin: `${tag}-adm`, r1: `${tag}-r1`, r2: `${tag}-r2`, r3: `${tag}-r3`, plain: `${tag}-plain` };
const roleOf: Record<string, string> = { [U.reviewer]: "reviewer", [U.admin]: "admin" };
const handle = (id: string) => `h${tag}${id.slice(-3)}`.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 20);
const P: Record<string, string> = {};
const R: Record<string, string> = {};
const found = (rows: { slug: string }[]) => rows.map((row) => row.slug.slice(tag.length + 1)).sort();
const refusal = (promise: Promise<unknown>) => promise.then(() => "", (error: unknown) => reportErrorKey(error) ?? String((error as Error).message));

async function prompt(label: string, owner = U.owner, hash?: string, approver = U.admin) {
  const id = (await pool.query(`INSERT INTO "prompt" ("id", "slug", "owner_id", "updated_at") VALUES (uuidv7(), $1, $2, now()) RETURNING "id"`, [`${tag}-${label}`, owner])).rows[0].id as string;
  const rev = (await pool.query(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at") VALUES (uuidv7(), $1, 1, $2, 's', $3, now()) RETURNING "id"`, [id, label, hash ?? `${tag}-h-${label}`])).rows[0].id as string;
  await pool.query(`UPDATE "prompt" SET "status" = 'submitted', "visibility" = 'public' WHERE "id" = $1`, [id]);
  await pool.query(`UPDATE "prompt_revision" SET "state" = 'submitted', "submitted_at" = now() WHERE "id" = $1`, [rev]);
  await pool.query(`SELECT "prompy_review_approve"($1, $2, NULL)`, [rev, approver]);
  P[label] = id;
  return id;
}
async function report(label: string, promptLabel: string, reporter: string, reason: string, ago: string, status = "open") {
  // The database only accepts a new report as open (issue #17), so a handled one is filed open and then moved.
  const id = (await pool.query(`INSERT INTO "report" ("id", "prompt_id", "reporter_id", "reason", "details", "created_at", "updated_at") VALUES (uuidv7(), $1, $2, $3, $4, now() - ($5)::interval, now() - ($5)::interval) RETURNING "id"`, [P[promptLabel], reporter, reason, `details of ${label}`, ago])).rows[0].id as string;
  if (status !== "open") await pool.query(`UPDATE "report" SET "status" = $2, "handled_at" = now(), "resolution_note" = 'Handled earlier.', "updated_at" = now() WHERE "id" = $1`, [id, status]);
  R[label] = id;
  return id;
}
const version = async (id: string) => (await pool.query(`SELECT "updated_at" FROM "report" WHERE "id" = $1`, [id])).rows[0].updated_at as Date;
let viewer = `${tag}-nobody`; // who is looking; staff never see reports about their own prompts
const list = async (status: "open" | "actioned" | "dismissed", reason: string | null = null) => {
  // The queue is paged, and a busy test branch can hold older groups: read every page, then keep this run's.
  const groups: Awaited<ReturnType<typeof reports.listQueue>>["rows"] = [];
  for (let offset = 0, guard = 0; guard < 400; guard += 1, offset += REPORT_PAGE_SIZE) {
    const page = await reports.listQueue(parseReportFilters({ status, offset: String(offset), ...(reason ? { reason } : {}) }), viewer);
    groups.push(...page.rows);
    if (!page.more) break;
  }
  return groups.filter((row) => row.slug.startsWith(tag));
};

before(async () => {
  for (const id of Object.values(U)) {
    await pool.query(`INSERT INTO "user" ("id", "name", "email", "email_verified", "role", "created_at", "updated_at") VALUES ($1, $1, $2, true, $3, now(), now())`, [id, `${id}@reports-test.invalid`, roleOf[id] ?? "user"]);
    await pool.query(`INSERT INTO "profile" ("user_id", "handle", "display_name", "updated_at") VALUES ($1, $2, $1, now())`, [id, handle(id)]);
  }
  await prompt("a"); await prompt("b"); await prompt("c"); await prompt("d"); await prompt("e");
  await prompt("copy1", U.owner, `${tag}-same`); await prompt("copy2", U.plain, `${tag}-same`);
  await prompt("mine", U.reviewer);
  await report("a1", "a", U.r1, "copied", "3 days");
  await report("a2", "a", U.r2, "spam", "1 day");
  await report("b1", "b", U.r1, "broken", "2 days", "actioned");
  await report("c1", "c", U.r1, "misleading", "5 days", "dismissed");
  await report("d1", "d", U.r2, "spam", "4 days");
  await report("e1", "e", U.r2, "spam", "1 hour");
  await report("copy1r", "copy1", U.r1, "copied", "2 hours");
  await report("mine1", "mine", U.r1, "unsafe", "1 hour");
});

after(async () => {
  const owned = (await pool.query(`SELECT "id" FROM "prompt" WHERE "owner_id" LIKE $1`, [`${tag}%`])).rows.map((row) => row.id);
  await pool.query(`DELETE FROM "audit_log" WHERE "target_id" = ANY($1) OR "target_id" = ANY($2)`, [Object.values(R), Object.values(U)]).catch(() => {});
  await pool.query(`DELETE FROM "prompt" WHERE "id" = ANY($1)`, [owned]).catch(() => {});
  await pool.query(`DELETE FROM "user" WHERE "id" LIKE $1`, [`${tag}%`]).catch(() => {});
  await pool.end();
  await db.$disconnect();
});

describe("the queue", () => {
  it("shows every status in exactly one list", async () => {
    const lists = { open: await list("open"), actioned: await list("actioned"), dismissed: await list("dismissed") };
    assert.deepEqual(found(lists.open), ["a", "copy1", "d", "e", "mine"]);
    assert.deepEqual(found(lists.actioned), ["b"]);
    assert.deepEqual(found(lists.dismissed), ["c"]);
    const total = Object.values(lists).reduce((sum, rows) => sum + rows.reduce((n, row) => n + row.reports, 0), 0);
    assert.equal(total, Object.keys(R).length);
  });
  it("groups by prompt, oldest first, and links the oldest report", async () => {
    const open = await list("open");
    const a = open.find((row) => row.slug === `${tag}-a`)!;
    assert.equal(a.reports, 2);
    assert.equal(a.firstReportId, R.a1);
    assert.deepEqual(a.reasons, ["copied", "spam"]);
    const ages = open.map((row) => row.oldest.getTime());
    assert.deepEqual(ages, [...ages].sort((x, y) => x - y));
  });
  it("filters by reason", async () => {
    assert.deepEqual(found(await list("open", "spam")), ["a", "d", "e"]);
    assert.deepEqual(found(await list("open", "copied")), ["a", "copy1"]);
    assert.deepEqual(found(await list("actioned", "spam")), []);
  });
  it("counts each tab for the reason filter", async () => {
    const counts = await reports.statusCounts("broken", viewer);
    assert.ok((counts.actioned ?? 0) >= 1);
  });
});

describe("a report's page data", () => {
  it("gives the reporter, creator history, other reports and possible copies", async () => {
    const detail = (await reports.getReport(R.a1, viewer))!;
    assert.equal(detail.reporterHandle, handle(U.r1));
    assert.equal(detail.details, "details of a1");
    assert.equal(detail.status, "open");
    assert.ok(detail.revisionId);
    assert.ok(detail.ownerPrompts >= 6 && detail.ownerReports >= 6 && detail.ownerReportsActioned >= 1);
    assert.ok(detail.reporterReports >= 4 && detail.reporterDismissed >= 1);
    const siblings = await reports.siblingReports(detail.promptId, detail.reportId, viewer);
    assert.deepEqual(siblings.map((s) => s.reportId), [R.a2]);
    const copies = await reports.contentMatches(P.copy1);
    assert.deepEqual(copies.map((m) => m.promptId), [P.copy2]);
    assert.deepEqual(await reports.contentMatches(P.a), []);
  });
  it("returns nothing for an unknown report", async () => {
    assert.equal(await reports.getReport("00000000-0000-7000-8000-000000000000", viewer), null);
  });
});

describe("reports about your own prompt", () => {
  it("are left out of the queue, the counts, the report page and the reporter list for that person", async () => {
    // U.reviewer owns the "mine" prompt, which has one open report from r1.
    assert.ok(found(await list("open")).includes("mine"));
    viewer = U.reviewer;
    try {
      assert.ok(!found(await list("open")).includes("mine"));
      assert.equal(await reports.getReport(R.mine1, U.reviewer), null);
      assert.ok(!(await reports.reporterOpenReports(U.r1, U.reviewer)).reports.some((r) => r.reportId === R.mine1));
      assert.ok(found(await list("open")).includes("a"), "other people's prompts are still listed");
    } finally {
      viewer = `${tag}-nobody`;
    }
    assert.ok((await reports.getReport(R.mine1, viewer)) !== null, "anyone else still sees it");
  });
  it("are shown to an admin or the superadmin, who may resolve them and leave an audit mark", async () => {
    await prompt("adminown", U.admin, undefined, U.reviewer);
    const own = await report("adminown1", "adminown", U.r1, "spam", "1 hour");
    // Scope null is what an admin or the superadmin gets (lib/reports/scope.ts).
    assert.ok(found(await list("open")).includes("adminown"), "in the queue");
    assert.ok((await reports.getReport(own, null)) !== null, "on the report page");
    assert.ok((await reports.reporterOpenReports(U.r1, null)).reports.some((r) => r.reportId === own), "in the reporter's list");
    assert.equal((await reports.getReport(own, U.admin))?.reportId, undefined, "and a reviewer-style scope on the same person still hides it");
    await reports.resolveReport({ actorId: U.admin, reportId: own, status: "dismissed", note: "Not an issue.", expected: await version(own) });
    assert.equal((await pool.query(`SELECT "status" FROM "report" WHERE "id" = $1`, [own])).rows[0].status, "dismissed");
    const audit = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'report.resolve' AND "target_id" = $1`, [own])).rows[0];
    assert.equal(audit.data.ownPrompt, true, "the entry says it was their own prompt");
    const other = await report("otherown", "e", U.r1, "spam", "1 hour");
    await reports.resolveReport({ actorId: U.reviewer, reportId: other, status: "dismissed", note: "ok", expected: await version(other) });
    const plain = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'report.resolve' AND "target_id" = $1`, [other])).rows[0];
    assert.equal(plain.data.ownPrompt, undefined, "an ordinary resolve is not marked");
  });
});

describe("resolving", () => {
  it("moves an open report to actioned, records who and why, and audits it", async () => {
    await reports.resolveReport({ actorId: U.reviewer, reportId: R.a1, status: "actioned", note: "  Took it down.  ", expected: await version(R.a1) });
    const row = (await pool.query(`SELECT "status", "handled_by", "handled_at", "resolution_note" FROM "report" WHERE "id" = $1`, [R.a1])).rows[0];
    assert.equal(row.status, "actioned");
    assert.equal(row.handled_by, U.reviewer);
    assert.ok(row.handled_at);
    assert.equal(row.resolution_note, "Took it down.");
    const audit = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'report.resolve' AND "target_id" = $1`, [R.a1])).rows;
    assert.equal(audit.length, 1);
    assert.equal(audit[0].data.status, "actioned");
    assert.ok(!JSON.stringify(audit[0].data).includes("Took it down"), "the note text is not copied into the audit entry");
    assert.ok(found(await list("actioned")).includes("a"));
    // The prompt still has its other open report, so it is in both lists, once each.
    assert.equal((await list("open")).find((group) => group.slug === `${tag}-a`)?.reports, 1);
  });
  it("refuses a second resolution of the same report as stale", async () => {
    assert.equal(await refusal(reports.resolveReport({ actorId: U.admin, reportId: R.a1, status: "dismissed", note: "late", expected: await version(R.a1) })), "report_stale");
  });
  it("refuses a resolution based on an out-of-date page", async () => {
    const old = await version(R.d1);
    await pool.query(`UPDATE "report" SET "updated_at" = now() WHERE "id" = $1`, [R.d1]);
    assert.equal(await refusal(reports.resolveReport({ actorId: U.admin, reportId: R.d1, status: "dismissed", note: "x", expected: old })), "report_stale");
    assert.equal((await pool.query(`SELECT "status" FROM "report" WHERE "id" = $1`, [R.d1])).rows[0].status, "open");
  });
  it("requires a note of 1 to 2,000 characters and a real resolution", async () => {
    const expected = await version(R.e1);
    assert.equal(await refusal(reports.resolveReport({ actorId: U.admin, reportId: R.e1, status: "dismissed", note: "   ", expected })), "report_note_required");
    assert.equal(await refusal(reports.resolveReport({ actorId: U.admin, reportId: R.e1, status: "dismissed", note: "x".repeat(2001), expected })), "report_note_too_long");
    assert.equal(await refusal(reports.resolveReport({ actorId: U.admin, reportId: R.e1, status: "open" as "actioned", note: "x", expected })), "report_status");
    assert.equal((await pool.query(`SELECT "status" FROM "report" WHERE "id" = $1`, [R.e1])).rows[0].status, "open");
  });
  it("refuses people who are not staff, and a reviewer's report about their own prompt", async () => {
    const expected = await version(R.e1);
    assert.match(await refusal(reports.resolveReport({ actorId: U.plain, reportId: R.e1, status: "dismissed", note: "x", expected })), /prompy_admin_not_staff/);
    assert.equal(await refusal(reports.resolveReport({ actorId: U.reviewer, reportId: R.mine1, status: "dismissed", note: "x", expected: await version(R.mine1) })), "report_self");
    assert.equal(await refusal(reports.resolveReport({ actorId: U.admin, reportId: "00000000-0000-7000-8000-000000000000", status: "dismissed", note: "x", expected })), "report_not_found");
  });
});

describe("bulk dismiss", () => {
  it("is for admins only", async () => {
    assert.match(await refusal(reports.bulkDismiss({ actorId: U.reviewer, reporterId: U.r2, note: "spam", ids: [R.e1] })), /prompy_admin_not_admin/);
    assert.equal((await pool.query(`SELECT "status" FROM "report" WHERE "id" = $1`, [R.e1])).rows[0].status, "open");
  });
  it("dismisses only the listed reports that are still open and really that reporter's", async () => {
    // d1 and e1 are r2's open reports; a1 is r1's (already actioned); mine1 is r1's open report.
    const count = await reports.bulkDismiss({ actorId: U.admin, reporterId: U.r2, note: "Obvious spam.", ids: [R.d1, R.e1, R.a1, R.mine1] });
    assert.equal(count, 2);
    for (const id of [R.d1, R.e1]) assert.equal((await pool.query(`SELECT "status" FROM "report" WHERE "id" = $1`, [id])).rows[0].status, "dismissed");
    assert.equal((await pool.query(`SELECT "status" FROM "report" WHERE "id" = $1`, [R.a1])).rows[0].status, "actioned");
    assert.equal((await pool.query(`SELECT "status" FROM "report" WHERE "id" = $1`, [R.mine1])).rows[0].status, "open");
    const audit = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'report.bulk_dismiss' AND "target_id" = $1`, [U.r2])).rows;
    assert.equal(audit.length, 1);
    assert.equal(audit[0].data.count, 2);
  });
  it("does nothing, and writes no audit entry, when nothing is still open", async () => {
    assert.equal(await reports.bulkDismiss({ actorId: U.admin, reporterId: U.r2, note: "again", ids: [R.d1] }), 0);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "audit_log" WHERE "action" = 'report.bulk_dismiss' AND "target_id" = $1`, [U.r2])).rows[0].n, 1);
  });
  it("needs a note and 1 to 50 ids", async () => {
    assert.equal(await refusal(reports.bulkDismiss({ actorId: U.admin, reporterId: U.r1, note: " ", ids: [R.mine1] })), "report_note_required");
    assert.equal(await refusal(reports.bulkDismiss({ actorId: U.admin, reporterId: U.r1, note: "x", ids: [] })), "report_bulk_size");
    assert.equal(await refusal(reports.bulkDismiss({ actorId: U.admin, reporterId: U.r1, note: "x", ids: Array.from({ length: 51 }, () => R.mine1) })), "report_bulk_size");
  });
  it("lists a reporter's open reports for the confirm page", async () => {
    const open = await reports.reporterOpenReports(U.r1, viewer);
    assert.equal(open.handle, handle(U.r1));
    const ids = open.reports.map((r) => r.reportId);
    assert.ok(ids.includes(R.mine1) && ids.includes(R.copy1r));
    assert.ok(!ids.includes(R.a1));
  });
});

describe("review fixes", () => {
  it("bulk dismiss now includes reports about the acting admin's own prompts too", async () => {
    await prompt("adminp", U.admin, undefined, U.reviewer);
    await report("r3adm", "adminp", U.r3, "spam", "3 hours");
    await report("r3e", "e", U.r3, "spam", "2 hours");
    const count = await reports.bulkDismiss({ actorId: U.admin, reporterId: U.r3, note: "Spam run.", ids: [R.r3adm, R.r3e] });
    assert.equal(count, 2);
    assert.equal((await pool.query(`SELECT "status" FROM "report" WHERE "id" = $1`, [R.r3adm])).rows[0].status, "dismissed");
    assert.equal((await pool.query(`SELECT "status" FROM "report" WHERE "id" = $1`, [R.r3e])).rows[0].status, "dismissed");
    assert.equal(await reports.bulkDismiss({ actorId: U.admin, reporterId: U.r3, note: "again", ids: [R.r3adm] }), 0, "already dismissed");
    const marked = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'report.bulk_dismiss' AND "target_id" = $1 ORDER BY "id" DESC LIMIT 1`, [U.r3])).rows[0];
    assert.equal(marked.data.ownPrompt, true, "a batch that dismissed a report about the admin's own prompt is marked");
    assert.equal(marked.data.count, 2);
    // A batch with none of the admin's own prompts is not marked.
    const plainReport = await report("r2plain", "e", U.r2, "spam", "2 hours");
    assert.equal(await reports.bulkDismiss({ actorId: U.admin, reporterId: U.r2, note: "Spam run.", ids: [plainReport] }), 1);
    const plain = (await pool.query(`SELECT "data" FROM "audit_log" WHERE "action" = 'report.bulk_dismiss' AND "target_id" = $1 ORDER BY "id" DESC LIMIT 1`, [U.r2])).rows[0];
    assert.equal(plain.data.ownPrompt, undefined, "an ordinary batch is not marked");
    // Selected but not dismissed (already handled) does not mark either.
    assert.equal(await reports.bulkDismiss({ actorId: U.admin, reporterId: U.r3, note: "again", ids: [R.r3adm] }), 0);
    const still = (await pool.query(`SELECT count(*)::int AS n FROM "audit_log" WHERE "action" = 'report.bulk_dismiss' AND "target_id" = $1`, [U.r3])).rows[0].n;
    assert.equal(still, 1, "no new entry when nothing was dismissed");
  });
  it("the confirm list leaves out a reviewer's own prompts, not an admin's", async () => {
    await prompt("revown3", U.reviewer, undefined, U.admin);
    const mine = await report("r3rev", "revown3", U.r3, "spam", "1 hour");
    const forReviewer = await reports.reporterOpenReports(U.r3, U.reviewer);
    assert.ok(!forReviewer.reports.some((r) => r.reportId === mine), "hidden from the reviewer who owns it");
    const forAdmin = await reports.reporterOpenReports(U.r3, null);
    assert.ok(forAdmin.reports.some((r) => r.reportId === mine), "shown to an admin");
  });
  it("possible copies lists each other prompt once, with its newest matching title", async () => {
    // A second version of copy2 with the same body text but another title used to list copy2 twice.
    await pool.query(`INSERT INTO "prompt_revision" ("id", "prompt_id", "version", "title", "summary", "content_hash", "updated_at") VALUES (uuidv7(), $1, 2, 'copy2 retitled', 's', $2, now())`, [P.copy2, `${tag}-same`]);
    const copies = await reports.contentMatches(P.copy1);
    assert.deepEqual(copies.map((m) => m.promptId), [P.copy2]);
    assert.equal(copies[0].title, "copy2 retitled");
  });
});
