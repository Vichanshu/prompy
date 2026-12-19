import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { cleanBatch, cleanEvent, EVENT_NAMES, EVENTS, MAX_BATCH, ROUTES, type EventRule } from "@/lib/analytics/catalog";
import { asksNotToBeTracked, isBot, readAddress, readClientInfo } from "@/lib/analytics/client-info";
import { collectionOn } from "@/lib/server/analytics/settings";

const root = fileURLToPath(new URL("../../", import.meta.url));
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const event = (name: string, data: unknown, over: object = {}) => ({ id: randomUUID(), name, version: 1, data, ...over });
const view = (data: object) => cleanEvent(event("page_view", { route: "/", ...data }), "browser")?.data;

describe("the event catalog", () => {
  it("is written down in docs/analytics.md, every event with every field", () => {
    const lines = readFileSync(`${root}docs/analytics.md`, "utf8").split("\n");
    for (const name of EVENT_NAMES) {
      const row = lines.find((line) => line.startsWith(`| \`${name}\` |`));
      assert.ok(row, `${name} is missing from docs/analytics.md`);
      for (const field of Object.keys(EVENTS[name].fields)) assert.ok(row.includes(`\`${field}\``), `${name}.${field}`);
    }
  });

  it("is the same list the database accepts", () => {
    const sql = readFileSync(`${root}prisma/migrations/20261219080000_analytics_events/migration.sql`, "utf8");
    const list = /"analytics_event_name" CHECK \("name" IN \(([^)]*)\)/.exec(sql)?.[1] ?? "";
    assert.deepEqual([...list.matchAll(/'(\w+)'/g)].map((match) => match[1]).sort(), [...EVENT_NAMES].sort());
  });

  it("knows every page of the app", () => {
    const pages = readdirSync(`${root}app`, { recursive: true, encoding: "utf8" })
      .map((path) => path.replaceAll("\\", "/"))
      .filter((path) => path === "page.tsx" || path.endsWith("/page.tsx"))
      .map((path) => `/${path.slice(0, -"page.tsx".length)}`.replace(/(.)\/$/, "$1"));
    assert.deepEqual(pages.sort(), ROUTES.filter((route) => route !== "other").sort());
  });

  it("has no field that could hold text people wrote", () => {
    for (const name of EVENT_NAMES) {
      const rule: EventRule = EVENTS[name];
      for (const [key, field] of Object.entries(rule.fields)) {
        assert.ok(["uuid", "host", "tag", "bool", "number", "enum", "set"].includes(field.kind));
        if (field.kind === "host") assert.equal(key, "referrerHost");
        if (field.kind === "tag") assert.match(key, /^utm/);
      }
    }
  });
});

describe("checking an event", () => {
  it("drops unknown names, versions, ids and sources", () => {
    const data = { route: "/" };
    assert.ok(cleanEvent(event("page_view", data), "browser"));
    for (const bad of [
      event("page_viewed", data), event("constructor", data), event("page_view", data, { version: 2 }),
      event("page_view", data, { id: "1" }), event("page_view", data, { id: undefined }), null, "x", [], 5,
    ]) assert.equal(cleanEvent(bad, "browser"), null, JSON.stringify(bad));
    const star = event("star_changed", { promptId: randomUUID(), change: "added" });
    assert.ok(cleanEvent(star, "server"));
    assert.equal(cleanEvent(star, "browser"), null, "the browser cannot claim a star");
    assert.ok(cleanEvent(event("library_action", { action: "copied" }), "browser"));
    assert.equal(cleanEvent(event("library_action", { action: "created" }), "browser"), null);
  });

  it("drops an event without a required field, and leaves out unknown or bad optional ones", () => {
    assert.equal(cleanEvent(event("page_view", {}), "browser"), null);
    assert.equal(cleanEvent(event("page_view", { route: "/prompt/my-private-title" }), "browser"), null);
    assert.deepEqual(view({ q: "my search", email: "a@b.co", country: "IN", device: "tv", promptId: "x", from: "/nope" }), { route: "/" });
    assert.deepEqual(
      cleanEvent(event("search_performed", {
        searchId: "0193C8E2-0000-7000-8000-000000000000", place: "explore", hasText: true,
        filters: ["tool", "secret", "hub"], results: "0", mode: "hybrid", text: "my search",
      }), "browser")?.data,
      { searchId: "0193c8e2-0000-7000-8000-000000000000", place: "explore", hasText: true, filters: ["hub", "tool"], results: "0", mode: "hybrid" },
    );
  });

  it("keeps a referrer's host name only", () => {
    assert.equal(view({ referrerHost: "WWW.Google.com" })?.referrerHost, "google.com");
    for (const bad of [
      "https://google.com/search?q=x", "google.com/path", "user@mail.com", "203.0.113.9", "localhost", "[::1]",
      "a.com:80", `${"a".repeat(120)}.com`, "", 5, null,
    ]) assert.equal(view({ referrerHost: bad })?.referrerHost, undefined, String(bad));
  });

  it("keeps campaign words but never an email, link, phone number or long value", () => {
    assert.equal(view({ utmCampaign: " Launch_2026-12 " })?.utmCampaign, "launch_2026-12");
    for (const bad of ["me@mail.com", "https://x.y", "a=b", "a%40b", "+919876543210", "x9876543210", "919-876-543-210", "91 98765 43210", "9198.765_43210", "a".repeat(51), "a\nb", {}]) {
      assert.equal(view({ utmCampaign: bad })?.utmCampaign, undefined, String(bad));
    }
  });

  it("refuses a formatted phone number in any campaign field, and keeps ordinary labels", () => {
    for (const field of ["utmSource", "utmMedium", "utmCampaign"]) {
      assert.equal(view({ [field]: "919-876-543-210" })?.[field], undefined, field);
      assert.equal(view({ [field]: "919 876 543 210" })?.[field], undefined, field);
      assert.equal(view({ [field]: "launch 2026-12 wave-3" })?.[field], "launch 2026-12 wave-3", field);
    }
  });

  it("limits numbers", () => {
    const amount = (value: unknown) => cleanEvent(event("web_vital", { route: "/", vital: "LCP", amount: value }), "browser")?.data.amount;
    assert.equal(amount(1234.56789), 1234.568);
    for (const bad of [-1, 60_001, NaN, Infinity, "5", null]) assert.equal(amount(bad), undefined, String(bad));
  });

  it("takes at most one batch, each id once", () => {
    const one = event("page_view", { route: "/" });
    assert.equal(cleanBatch({ events: [one, one, { ...one, id: one.id.toUpperCase() }] }).length, 1);
    const many = Array.from({ length: MAX_BATCH + 5 }, () => event("page_view", { route: "/" }));
    assert.equal(cleanBatch({ events: many }).length, MAX_BATCH);
    for (const bad of [null, [], {}, { events: {} }, "x"]) assert.deepEqual(cleanBatch(bad), []);
  });
});

describe("reading the request", () => {
  const info = (agent: string, country?: string) =>
    readClientInfo(new Headers({ "user-agent": agent, ...(country ? { "x-vercel-ip-country": country } : {}) }));

  it("names a coarse device, browser and system", () => {
    assert.deepEqual(info(CHROME, "IN"), { device: "desktop", browser: "chrome", os: "windows", country: "IN" });
    assert.deepEqual(info(`${CHROME} Edg/140.0.0.0`).browser, "edge");
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    assert.deepEqual(info(iphone, "India"), { device: "mobile", browser: "safari", os: "ios", country: null });
    const tablet = "Mozilla/5.0 (Linux; Android 15; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
    assert.deepEqual(info(tablet), { device: "tablet", browser: "chrome", os: "android", country: null });
  });

  it("recognises bots and automated browsers", () => {
    for (const bot of [
      null, "", "curl/8.5.0", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      CHROME.replace("Chrome/", "HeadlessChrome/"), "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    ]) assert.equal(isBot(bot), true, String(bot));
    assert.equal(isBot(CHROME), false);
  });

  it("respects both privacy signals and prefers the address Vercel sets", () => {
    assert.equal(asksNotToBeTracked(new Headers({ dnt: "1" })), true);
    assert.equal(asksNotToBeTracked(new Headers({ "sec-gpc": "1" })), true);
    assert.equal(asksNotToBeTracked(new Headers({ dnt: "0" })), false);
    assert.equal(readAddress(new Headers({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "198.51.100.1" })), "203.0.113.9");
    assert.equal(readAddress(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" })), "198.51.100.1");
  });
});

describe("the switch", () => {
  it("is off unless it is on and this is the production deployment, or a local test run", () => {
    assert.equal(collectionOn({}), false);
    assert.equal(collectionOn({ VERCEL_ENV: "production" }), false);
    assert.equal(collectionOn({ ANALYTICS_ENABLED: "on" }), false);
    assert.equal(collectionOn({ ANALYTICS_ENABLED: "on", VERCEL_ENV: "production" }), true);
    assert.equal(collectionOn({ ANALYTICS_ENABLED: "on", VERCEL_ENV: "preview", ANALYTICS_ALLOW_LOCAL: "on" }), false);
    assert.equal(collectionOn({ ANALYTICS_ENABLED: "on", ANALYTICS_ALLOW_LOCAL: "on" }), true);
    assert.equal(collectionOn({ ANALYTICS_ALLOW_LOCAL: "on" }), false);
  });

  it("the sign-in gate lets through the one path and nothing under it", () => {
    const proxy = readFileSync(`${root}proxy.ts`, "utf8");
    assert.match(proxy, /isEventsRoute = \(pathname: string\) => pathname === "\/api\/events";/);
  });
});
