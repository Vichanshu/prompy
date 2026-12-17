import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canReportPrompt } from "@/lib/reports/eligibility";
import {
  REPORT_DETAILS_MAX,
  REPORT_DETAILS_MIN,
  REPORT_MESSAGES,
  REPORT_REASONS,
  unicodeLength,
  validateReportInput,
} from "@/lib/reports/validation";

const VALID_ID = "0195f1a2-7c3b-7d4e-8f5a-123456789abc";
const VALID_REV = "0195f1a2-7c3b-7d4e-8f5a-123456789def";

describe("validateReportInput", () => {
  it("accepts every valid reason with trimmed details and normalizes UUIDs to lowercase", () => {
    for (const reason of REPORT_REASONS) {
      const result = validateReportInput({
        promptId: VALID_ID.toUpperCase(),
        revisionId: VALID_REV.toUpperCase(),
        reason,
        details: "   This prompt produces broken output on the sample input.   ",
      });
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.data.promptId, VALID_ID);
        assert.equal(result.data.revisionId, VALID_REV);
        assert.equal(result.data.reason, reason);
        assert.equal(result.data.details, "This prompt produces broken output on the sample input.");
      }
    }
  });

  it("counts Unicode code points to match Postgres char_length()", () => {
    // ASCII boundary
    assert.equal(
      validateReportInput({ promptId: VALID_ID, revisionId: VALID_REV, reason: "broken", details: "abcdefghij" }).ok,
      true,
    );
    // 8 ASCII + 1 astral emoji = 9 code points (10 UTF-16 units) -> rejected
    assert.equal(unicodeLength("abcdefgh😀"), 9);
    assert.deepEqual(
      validateReportInput({ promptId: VALID_ID, revisionId: VALID_REV, reason: "broken", details: "abcdefgh😀" }),
      { ok: false, error: REPORT_MESSAGES.detailsRequired },
    );
    // 9 ASCII + 1 astral emoji = 10 code points -> accepted
    assert.equal(
      validateReportInput({ promptId: VALID_ID, revisionId: VALID_REV, reason: "broken", details: "abcdefghi😀" }).ok,
      true,
    );
    // Max boundary with astral emoji (2,000 code points = 4,000 UTF-16 units)
    assert.equal(
      validateReportInput({
        promptId: VALID_ID,
        revisionId: VALID_REV,
        reason: "copied",
        details: "😀".repeat(REPORT_DETAILS_MAX),
      }).ok,
      true,
    );
    assert.deepEqual(
      validateReportInput({
        promptId: VALID_ID,
        revisionId: VALID_REV,
        reason: "copied",
        details: "😀".repeat(REPORT_DETAILS_MAX + 1),
      }),
      { ok: false, error: REPORT_MESSAGES.detailsTooLong },
    );
  });

  it("requires details of at least 10 non-whitespace characters for every reason", () => {
    assert.equal(REPORT_DETAILS_MIN, 10);
    for (const reason of REPORT_REASONS) {
      for (const bad of ["", "   ", "too short", "   123456789   "]) {
        const result = validateReportInput({ promptId: VALID_ID, revisionId: VALID_REV, reason, details: bad });
        assert.deepEqual(result, { ok: false, error: REPORT_MESSAGES.detailsRequired });
      }
    }
  });

  it("rejects details over 2,000 characters", () => {
    const result = validateReportInput({
      promptId: VALID_ID,
      revisionId: VALID_REV,
      reason: "spam",
      details: "x".repeat(REPORT_DETAILS_MAX + 1),
    });
    assert.deepEqual(result, { ok: false, error: REPORT_MESSAGES.detailsTooLong });
  });

  it("rejects unknown keys and non-object payloads", () => {
    assert.deepEqual(validateReportInput(null), { ok: false, error: REPORT_MESSAGES.invalidPayload });
    assert.deepEqual(validateReportInput([]), { ok: false, error: REPORT_MESSAGES.invalidPayload });
    assert.deepEqual(validateReportInput("string"), { ok: false, error: REPORT_MESSAGES.invalidPayload });
    assert.deepEqual(
      validateReportInput({
        promptId: VALID_ID,
        revisionId: VALID_REV,
        reason: "spam",
        details: "This is definitely spam content.",
        status: "dismissed",
      }),
      { ok: false, error: REPORT_MESSAGES.unknownField },
    );
  });

  it("rejects type confusion, invalid UUIDs and unknown reasons", () => {
    assert.deepEqual(
      validateReportInput({ promptId: "not-a-uuid", revisionId: VALID_REV, reason: "spam", details: "Valid length details here." }),
      { ok: false, error: REPORT_MESSAGES.invalidPrompt },
    );
    assert.deepEqual(
      validateReportInput({ promptId: VALID_ID, revisionId: "bad-rev", reason: "spam", details: "Valid length details here." }),
      { ok: false, error: REPORT_MESSAGES.invalidRevision },
    );
    assert.deepEqual(
      validateReportInput({ promptId: VALID_ID, revisionId: VALID_REV, reason: "inaccurate", details: "Valid length details here." }),
      { ok: false, error: REPORT_MESSAGES.invalidReason },
    );
    assert.deepEqual(
      validateReportInput({ promptId: VALID_ID, revisionId: VALID_REV, reason: "spam", details: 1234567890 }),
      { ok: false, error: REPORT_MESSAGES.detailsRequired },
    );
    assert.deepEqual(
      validateReportInput({ promptId: VALID_ID, revisionId: VALID_REV, reason: { toString: () => "spam" }, details: "Valid length details." }),
      { ok: false, error: REPORT_MESSAGES.invalidReason },
    );
  });
});

describe("canReportPrompt", () => {
  it("never allows an owner to report their own prompt", () => {
    assert.equal(canReportPrompt({ isOwner: true, listed: true, entitled: false, ownerBanned: false }), false);
    assert.equal(canReportPrompt({ isOwner: true, listed: false, entitled: true, ownerBanned: false }), false);
  });

  it("excludes prompts whose creator is actively banned, even for entitled buyers", () => {
    assert.equal(canReportPrompt({ isOwner: false, listed: false, entitled: true, ownerBanned: true }), false);
    assert.equal(canReportPrompt({ isOwner: false, listed: true, entitled: false, ownerBanned: true }), false);
  });

  it("allows non-owners to report publicly listed prompts or entitled archived prompts of non-banned creators", () => {
    assert.equal(canReportPrompt({ isOwner: false, listed: true, entitled: false, ownerBanned: false }), true);
    assert.equal(canReportPrompt({ isOwner: false, listed: false, entitled: true, ownerBanned: false }), true);
    assert.equal(canReportPrompt({ isOwner: false, listed: true, entitled: true, ownerBanned: false }), true);
    assert.equal(canReportPrompt({ isOwner: false, listed: false, entitled: false, ownerBanned: false }), false);
  });
});
