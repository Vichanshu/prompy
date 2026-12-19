/**
 * Pure checks used by `scripts/check-headers.mjs` on a live response (issue #58), kept here so unit
 * tests can prove they catch a weakened policy.
 */

/** The directives of a Content-Security-Policy as name to list of tokens. */
export function parseCsp(csp: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of csp.split(";")) {
    const [name, ...tokens] = part.trim().split(/\s+/);
    if (name && !directives.has(name)) directives.set(name.toLowerCase(), tokens);
  }
  return directives;
}

const NONCE = /^'nonce-[A-Za-z0-9+/=]+'$/;

/** What is wrong with a live Content-Security-Policy compared with `buildCsp`; empty when it matches. */
export function cspProblems(csp: string): string[] {
  const directives = parseCsp(csp);
  const problems: string[] = [];
  const need = (name: string, token: string) => {
    if (!directives.get(name)?.includes(token)) problems.push(`${name} is missing ${token}`);
  };
  need("default-src", "'self'");
  need("frame-ancestors", "'none'");
  need("object-src", "'none'");
  need("base-uri", "'self'");
  need("form-action", "'self'");
  need("script-src", "'strict-dynamic'");
  if (!directives.has("upgrade-insecure-requests")) problems.push("upgrade-insecure-requests is missing");
  for (const name of ["script-src", "style-src"]) {
    if (!directives.get(name)?.some((token) => NONCE.test(token))) problems.push(`${name} has no nonce`);
  }
  for (const [name, tokens] of directives) {
    for (const token of tokens) {
      if (token === "'unsafe-inline'" || token === "'unsafe-eval'" || token === "*" || token === "http:") problems.push(`${name} must not contain ${token}`);
    }
  }
  return problems;
}

/** True when the group for every crawler (`User-agent: *`) disallows the whole site. */
export function robotsDisallowsAll(text: string): boolean {
  let inEveryone = false;
  let sawRule = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("#")[0].trim();
    if (!line) continue;
    const [field, ...rest] = line.split(":");
    const key = field.trim().toLowerCase();
    const value = rest.join(":").trim();
    if (key === "user-agent") {
      if (sawRule) inEveryone = false; // a new group starts after rules
      sawRule = false;
      if (value === "*") inEveryone = true;
      continue;
    }
    sawRule = true;
    if (inEveryone && key === "disallow" && value === "/") return true;
  }
  return false;
}
