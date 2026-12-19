import type { DEVICES } from "./catalog";

/**
 * What the server reads from a request's own headers (issue #100): a coarse
 * device, browser and system family, the country Vercel adds, and whether the
 * request must not be counted at all. Pure. The full browser string is never
 * stored.
 */
export type ClientInfo = { device: (typeof DEVICES)[number]; browser: string; os: string; country: string | null };

const family = (agent: string, families: readonly (readonly [RegExp, string])[]) =>
  families.find(([pattern]) => pattern.test(agent))?.[1] ?? "other";

// Order matters: most browsers also claim to be Chrome or Safari.
const BROWSERS = [
  [/Edg(e|A|iOS)?\//, "edge"],
  [/OPR\/|OPT\/|Opera/, "opera"],
  [/SamsungBrowser\//, "samsung"],
  [/Firefox\/|FxiOS\//, "firefox"],
  [/Chrome\/|CriOS\//, "chrome"],
  [/Version\/.*Safari\//, "safari"],
] as const;
const SYSTEMS = [
  [/Windows/, "windows"],
  [/Android/, "android"],
  [/iPhone|iPad|iPod/, "ios"],
  [/CrOS/, "chromeos"],
  [/Mac OS X|Macintosh/, "macos"],
  [/Linux/, "linux"],
] as const;

const BOT =
  /bot\b|bot[/_-]|crawl|spider|slurp|headless|lighthouse|pagespeed|phantomjs|puppeteer|playwright|selenium|webdriver|facebookexternalhit|embedly|uptime|pingdom|curl\/|wget\/|python|java\/|okhttp|go-http|node-fetch|axios|undici|postman|scrapy|httpclient/i;

/** Known bots and automated browsers, or no real browser string at all. */
export const isBot = (agent: string | null): boolean => !agent || agent.length < 20 || BOT.test(agent);

/** Do Not Track or Global Privacy Control is on. */
export const asksNotToBeTracked = (headers: Headers): boolean =>
  headers.get("dnt") === "1" || headers.get("sec-gpc") === "1";

export function readClientInfo(headers: Headers): ClientInfo {
  const agent = headers.get("user-agent") ?? "";
  const country = headers.get("x-vercel-ip-country") ?? "";
  const tablet = /iPad|Tablet/.test(agent) || (/Android/.test(agent) && !/Mobile/.test(agent));
  return {
    device: tablet ? "tablet" : /Mobi|iPhone|iPod/.test(agent) ? "mobile" : "desktop",
    browser: family(agent, BROWSERS),
    os: family(agent, SYSTEMS),
    country: /^[A-Z]{2}$/.test(country) ? country : null,
  };
}

/** The address, used in memory to make the visitor key and never stored. Vercel sets both headers itself. */
export const readAddress = (headers: Headers): string =>
  headers.get("x-real-ip")?.trim() || headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
