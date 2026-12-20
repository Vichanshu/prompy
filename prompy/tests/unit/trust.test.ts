import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { trustOf, trustSelect, type TrustRow } from "@/lib/trust";

const submittedAt = new Date("2026-12-10T09:00:00Z");
const test = (id: string, modelName: string, outcome: "pass" | "fail", day: number, submission: Date | null = submittedAt) => ({
  id, modelName, outcome, submissionAt: submission, testedOn: new Date(Date.UTC(2026, 11, day)), createdAt: new Date(Date.UTC(2026, 11, day, 12)),
});
const row = (over: Partial<TrustRow> = {}): TrustRow => ({ submittedAt, reviewDecisions: [], tests: [], ...over });

describe("trust labels", () => {
  it("needs a record for anything above Community, and gives samples none", () => {
    assert.equal(trustOf(row(), false)?.level, "community");
    assert.equal(trustOf(row(), true), null);
    assert.equal(trustOf(row({ reviewDecisions: [{ id: "d" }] }), false)?.level, "reviewed");
  });

  it("shows each model whose newest record passed, with its date", () => {
    const trust = trustOf(row({ tests: [test("1", "Claude", "pass", 11), test("2", "GPT", "pass", 11), test("3", "gpt ", "fail", 12)] }), false);
    assert.deepEqual(trust, { level: "tested", tests: [{ model: "Claude", testedOn: "2026-12-11" }] });
  });

  it("ignores records made for an earlier submission", () => {
    const old = new Date("2026-12-01T00:00:00Z");
    assert.equal(trustOf(row({ tests: [test("1", "Claude", "pass", 11, old), test("2", "GPT", "pass", 11, null)] }), false)?.level, "community");
  });

  it("never reads staff notes or names", () => {
    assert.ok(!/notes|testedBy|reviewer|internalNote/i.test(JSON.stringify(trustSelect)));
  });
});
