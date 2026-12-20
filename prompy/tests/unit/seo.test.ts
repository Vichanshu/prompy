import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { robotsRules, sitemapEntries, siteUrl } from "@/lib/seo";

const production = { VERCEL_ENV: "production", BETTER_AUTH_URL: "https://www.prompy.tech" };

describe("search engine rules", () => {
  it("opens only the public pages in production", () => {
    assert.deepEqual(sitemapEntries(production).map((entry) => entry.url), ["https://www.prompy.tech/", "https://www.prompy.tech/privacy"]);
    assert.equal(robotsRules(production).rules.disallow, "/");
    assert.ok(!JSON.stringify(robotsRules(production)).includes("/prompt"));
  });

  it("hides preview and local deployments", () => {
    for (const env of [{}, { VERCEL_ENV: "preview", BETTER_AUTH_URL: "https://branch.vercel.app" }]) {
      assert.deepEqual(sitemapEntries(env), []);
      assert.deepEqual(robotsRules(env), { rules: { userAgent: "*", disallow: "/" } });
      assert.equal(siteUrl(env).host, "www.prompy.tech");
    }
  });
});
