import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { API_ROUTES, cleanEvent } from "@/lib/analytics/catalog";
import { errorRoute } from "@/lib/analytics/error-route";

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));

describe("error counting", () => {
  it("lists every API route that counts its errors", () => {
    const wrapped = files("app/api")
      .filter((file) => file.endsWith("/route.ts") && /withAuth[<(]/.test(readFileSync(file, "utf8")))
      .map((file) => file.replace(/^app/, "").replace(/\/route\.ts$/, ""));
    assert.deepEqual(wrapped.sort(), [...API_ROUTES].sort());
  });

  it("keeps only the pattern of an address or route file", () => {
    assert.equal(errorRoute("/api/me/prompts/6f1c2a9e-0000-4000-8000-000000000000/submit"), "/api/me/prompts/[id]/submit");
    assert.equal(errorRoute("/app/prompt/[slug]/page"), "/prompt/[slug]");
    assert.equal(errorRoute("/prompt/[slug]/page"), "/prompt/[slug]");
    assert.equal(errorRoute("/app/page"), "/");
    assert.equal(errorRoute("/api/unknown/token-abc"), "other");
    assert.equal(errorRoute("/reset/user@example.com"), "other");
  });

  it("has nowhere to put a message, email or token", () => {
    const event = cleanEvent({
      id: "6f1c2a9e-0000-4000-8000-000000000000", name: "server_error", version: 1,
      data: { route: "/api/hubs", error: "api", message: "user@example.com token=abc123", stack: "at x", digest: "1" },
    }, "server");
    assert.deepEqual(event?.data, { route: "/api/hubs", error: "api" });
  });
});
