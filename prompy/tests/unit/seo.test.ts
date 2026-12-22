import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { isPublicPage } from "@/lib/auth/public-pages";
import {
  CREATORS_SEO, EXPLORE_SEO, HOME_SEO, HUBS_SEO, PRIVACY_SEO, SKILLS_SEO, TAGS_SEO, WORKFLOWS_SEO,
} from "@/lib/seo/copy";
import { HOME_FAQ } from "@/lib/seo/faq";
import { breadcrumbLd, itemListLd, organizationLd, promptLd, serializeJsonLd, websiteLd } from "@/lib/seo/json-ld";
import { llmsText } from "@/lib/seo/llms";
import { isFilteredView, listingMetadata, pageMetadata } from "@/lib/seo/metadata";
import { PRIVATE_PATHS, robotsRules } from "@/lib/seo/robots";
import { absoluteUrl, indexable, siteUrl } from "@/lib/seo/site";
import { sitemapEntries, SITEMAP_LIMIT, STATIC_PAGES } from "@/lib/seo/sitemap";

const production = { VERCEL_ENV: "production", BETTER_AUTH_URL: "https://www.prompy.tech" };
const preview = { VERCEL_ENV: "preview", BETTER_AUTH_URL: "https://branch.vercel.app" };
const source = {
  prompts: [{ slug: "launch-email", updatedAt: new Date("2026-12-20T00:00:00Z") }],
  hubs: ["study"], tags: ["claude"], creators: ["ada"],
};

describe("site address and indexing", () => {
  it("indexes only the production deployment", () => {
    assert.equal(indexable(production), true);
    for (const env of [{}, preview, { VERCEL_ENV: "development" }]) assert.equal(indexable(env), false);
  });

  it("falls back to the real site and never advertises a preview address", () => {
    assert.equal(siteUrl({}).host, "www.prompy.tech");
    assert.equal(siteUrl(preview).host, "www.prompy.tech");
    assert.equal(absoluteUrl(production, "/hubs/study"), "https://www.prompy.tech/hubs/study");
  });
});

describe("page metadata", () => {
  const seo = { title: "T", description: "D", path: "/hubs/study" };

  it("sets canonical, Open Graph and Twitter tags, and allows indexing in production", () => {
    const meta = pageMetadata(seo, production);
    assert.deepEqual(meta.title, { absolute: "T" });
    assert.equal((meta.alternates as { canonical: string }).canonical, "/hubs/study");
    assert.equal((meta.openGraph as { url: string }).url, "/hubs/study");
    assert.equal((meta.twitter as { card: string }).card, "summary_large_image");
    assert.deepEqual(meta.robots, { index: true, follow: true });
  });

  it("never allows indexing outside production or when the page opts out", () => {
    assert.deepEqual(pageMetadata(seo, preview).robots, { index: false, follow: true });
    assert.deepEqual(pageMetadata({ ...seo, noindex: true }, production).robots, { index: false, follow: true });
  });

  it("keeps a search, filter, sort or page view out of results but points it at the plain address", () => {
    assert.equal(isFilteredView({}), false);
    assert.equal(isFilteredView({ q: "" }), false);
    for (const params of [{ q: "email" }, { sort: "stars" }, { cursor: "abc" }, { tag: ["a", "b"] }]) assert.equal(isFilteredView(params), true);
    const plain = listingMetadata(EXPLORE_SEO, {}, production);
    const filtered = listingMetadata(EXPLORE_SEO, { q: "email" }, production);
    assert.deepEqual(plain.robots, { index: true, follow: true });
    assert.deepEqual(filtered.robots, { index: false, follow: true });
    assert.equal((filtered.alternates as { canonical: string }).canonical, "/explore");
  });
});

describe("page copy", () => {
  const pages = { HOME_SEO, EXPLORE_SEO, SKILLS_SEO, WORKFLOWS_SEO, HUBS_SEO, TAGS_SEO, CREATORS_SEO, PRIVACY_SEO };

  for (const [name, seo] of Object.entries(pages)) {
    it(`${name} has a title and description of a useful length`, () => {
      assert.ok(seo.title.length >= 25 && seo.title.length <= 70, `${seo.title.length}: ${seo.title}`);
      assert.ok(seo.description.length >= 70 && seo.description.length <= 160, `${seo.description.length}: ${seo.description}`);
      assert.ok(seo.path.startsWith("/"));
    });
  }

  it("uses a different title and description on every page", () => {
    const titles = Object.values(pages).map((seo) => seo.title);
    const descriptions = Object.values(pages).map((seo) => seo.description);
    assert.equal(new Set(titles).size, titles.length);
    assert.equal(new Set(descriptions).size, descriptions.length);
  });

  it("names what people search for", () => {
    const home = `${HOME_SEO.title} ${HOME_SEO.description} ${HOME_SEO.keywords?.join(" ")}`.toLowerCase();
    for (const word of ["prompt hub", "skills", "marketplace", "chatgpt", "claude"]) assert.ok(home.includes(word), word);
    assert.match(`${SKILLS_SEO.title}`.toLowerCase(), /skills hub/);
  });

  it("answers each question with real text", () => {
    assert.ok(HOME_FAQ.length >= 5);
    for (const item of HOME_FAQ) {
      assert.ok(item.question.endsWith("?"));
      assert.ok(item.answer.length > 60);
    }
    assert.equal(new Set(HOME_FAQ.map((item) => item.question)).size, HOME_FAQ.length);
  });
});

describe("robots.txt", () => {
  it("lets crawlers read the public pages and points them at the sitemap in production", () => {
    const rules = robotsRules(production);
    assert.equal(rules.sitemap, "https://www.prompy.tech/sitemap.xml");
    assert.deepEqual("allow" in rules.rules ? rules.rules.allow : null, "/");
  });

  it("keeps every private area out", () => {
    const rules = robotsRules(production).rules;
    const disallow = "disallow" in rules ? rules.disallow : [];
    for (const path of ["/api/", "/dashboard", "/wallet", "/settings", "/checkout", "/create", "/practice"]) {
      assert.ok(Array.isArray(disallow) && (disallow as string[]).includes(path), path);
    }
    assert.ok(PRIVATE_PATHS.every((path) => !isPublicPage(path.replace(/\/$/, "")) || path === "/auth"));
  });

  it("blocks everything on previews and local runs", () => {
    for (const env of [{}, preview]) assert.deepEqual(robotsRules(env), { rules: { userAgent: "*", disallow: "/" } });
  });
});

describe("sitemap", () => {
  it("lists the fixed pages and every public prompt, hub, tag and creator", () => {
    const urls = sitemapEntries(production, source).map((entry) => entry.url);
    for (const path of STATIC_PAGES) assert.ok(urls.includes(`https://www.prompy.tech${path}`.replace(/\/$/, "/")), path);
    for (const path of ["/prompt/launch-email", "/hubs/study", "/tags/claude", "/creator/ada"]) assert.ok(urls.includes(`https://www.prompy.tech${path}`), path);
    assert.equal(new Set(urls).size, urls.length);
  });

  it("dates a prompt and is empty outside production", () => {
    const prompt = sitemapEntries(production, source).find((entry) => entry.url.endsWith("/launch-email"));
    assert.equal(prompt?.lastModified?.toISOString(), "2026-12-20T00:00:00.000Z");
    assert.deepEqual(sitemapEntries(preview, source), []);
    assert.deepEqual(sitemapEntries({}, source), []);
  });

  it("lists only pages guests can open and respects the size limit", () => {
    for (const path of STATIC_PAGES) assert.equal(isPublicPage(path), true, path);
    const many = { ...source, prompts: Array.from({ length: SITEMAP_LIMIT + 10 }, (_, i) => ({ slug: `p${i}`, updatedAt: new Date(0) })) };
    assert.equal(sitemapEntries(production, many).length, SITEMAP_LIMIT);
  });
});

describe("which pages a guest can open", () => {
  it("opens browsing, prompt pages and sign-in", () => {
    for (const path of ["/", "/explore", "/skills", "/workflows", "/hubs", "/hubs/study", "/tags", "/tags/claude", "/creators", "/creator/ada", "/creator/ada/prompts", "/prompt/launch-email", "/trending", "/auth", "/auth/register", "/privacy", "/opengraph-image"]) {
      assert.equal(isPublicPage(path), true, path);
    }
  });

  it("keeps everything personal, paid and staff-facing behind sign-in", () => {
    for (const path of ["/dashboard", "/dashboard/stars", "/wallet", "/wallet/topup/1", "/settings", "/create", "/checkout/launch-email", "/checkout/order/1", "/practice/launch-email", "/me", "/library", "/collections", "/collections/study", "/api/prompts/x", "/hubsx", "/prompts", "/explorer"]) {
      assert.equal(isPublicPage(path), false, path);
    }
  });
});

describe("structured data", () => {
  it("cannot end the script early or be read as markup", () => {
    const text = serializeJsonLd({ name: "</script><script>alert(1)</script> & \u2028" });
    assert.ok(!text.includes("</script>"));
    assert.ok(!text.includes("<"));
    assert.ok(!/[\u2028\u2029]/.test(text));
    assert.equal(JSON.parse(text.replace(/\\u003c/g, "<")).name.startsWith("<"), true);
  });

  it("describes the site with a search box, and the organisation", () => {
    const site = websiteLd(production, "d") as { potentialAction: { target: { urlTemplate: string } } };
    assert.equal(site.potentialAction.target.urlTemplate, "https://www.prompy.tech/explore?q={search_term_string}");
    assert.equal((organizationLd(production) as { url: string }).url, "https://www.prompy.tech/");
  });

  it("describes a prompt without its text", () => {
    const ld = promptLd(production, {
      slug: "launch-email", title: "Launch email", summary: "Public summary.", type: "prompt", free: true,
      tags: ["email", "marketing"], hub: "Work", language: "en", author: { name: "Ada", path: "/creator/ada" }, starCount: 4,
    }) as Record<string, unknown>;
    assert.equal(ld.url, "https://www.prompy.tech/prompt/launch-email");
    assert.equal(ld.isAccessibleForFree, true);
    assert.equal(ld.keywords, "email, marketing");
    assert.ok(!("text" in ld) && !("body" in ld));
  });

  it("numbers breadcrumbs and list entries from one", () => {
    const crumbs = breadcrumbLd(production, [{ name: "Explore", path: "/explore" }, { name: "Hub", path: "/hubs/x" }]) as { itemListElement: { position: number; item: string }[] };
    assert.deepEqual(crumbs.itemListElement.map((entry) => entry.position), [1, 2]);
    assert.equal(crumbs.itemListElement[1]?.item, "https://www.prompy.tech/hubs/x");
    assert.equal((itemListLd(production, "n", [{ name: "a", path: "/a" }]) as { numberOfItems: number }).numberOfItems, 1);
  });
});

describe("llms.txt", () => {
  it("says what Prompy is and links the public pages", () => {
    const text = llmsText(production);
    assert.match(text, /^# Prompy/);
    for (const path of ["/explore", "/skills", "/hubs"]) assert.ok(text.includes(`https://www.prompy.tech${path}`));
    assert.ok(!text.includes("/dashboard"));
  });
});

describe("source rules for guests", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, "..", "..", path), "utf8");

  it("treats an unverified account as a guest on every public page that reads the viewer", () => {
    for (const path of ["app/creator/[handle]/page.tsx", "app/creator/[handle]/[kind]/page.tsx", "app/prompt/[slug]/page.tsx", "components/browse-page.tsx"]) {
      const source = read(path);
      assert.ok(source.includes("getViewerId"), path);
      assert.ok(!/\bgetSession\(/.test(source), `${path} reads the raw session`);
    }
  });

  it("sends a session without a verified email to verification, not back to the page", () => {
    for (const path of ["app/auth/page.tsx", "app/auth/register/page.tsx"]) {
      assert.match(read(path), /emailVerified[\s\S]*verify-email/, path);
    }
  });

  it("lets only an account's search schedule indexing, and lists tags without the menu limit", () => {
    assert.match(read("lib/server/browse.ts"), /viewer\.userId !== undefined && semanticAvailability\(\) === "ready"/);
    assert.ok(!read("lib/server/sitemap-source.ts").includes("listPublicTags"));
  });
});
