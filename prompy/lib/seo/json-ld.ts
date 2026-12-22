/**
 * Structured data (schema.org JSON-LD) that helps search engines understand a
 * page. Pure builders, plus the one safe way to put JSON inside a <script>.
 * Only public fields go in: never prompt text, drafts or private details.
 */
import { absoluteUrl, SITE_NAME } from "./site";

type Env = Record<string, string | undefined>;
export type JsonLd = Record<string, unknown>;

/** Escapes what could end the script early or be read as markup. */
export function serializeJsonLd(data: JsonLd | JsonLd[]): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function organizationLd(env: Env): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: absoluteUrl(env, "/"),
    logo: absoluteUrl(env, "/icon.png"),
  };
}

/** The site, with a search box search engines may offer under the result. */
export function websiteLd(env: Env, description: string): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: absoluteUrl(env, "/"),
    description,
    inLanguage: "en",
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${absoluteUrl(env, "/explore")}?q={search_term_string}` },
      "query-input": "required name=search_term_string",
    },
  };
}

export type Crumb = { name: string; path: string };

export function breadcrumbLd(env: Env, crumbs: readonly Crumb[]): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(env, crumb.path),
    })),
  };
}

export type ItemListEntry = { name: string; path: string };

/** A list page: the first entries with their addresses. */
export function itemListLd(env: Env, name: string, entries: readonly ItemListEntry[]): JsonLd {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: entries.length,
    itemListElement: entries.map((entry, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: entry.name,
      url: absoluteUrl(env, entry.path),
    })),
  };
}

export type PromptLdInput = {
  slug: string;
  title: string;
  summary: string;
  type: "prompt" | "skill" | "workflow";
  free: boolean;
  tags: readonly string[];
  hub: string | null;
  language: string;
  author: { name: string; path: string | null };
  starCount: number;
};

/** One prompt, skill or workflow. Uses public listing fields only, never the prompt text. */
export function promptLd(env: Env, input: PromptLdInput): JsonLd {
  const kind = input.type === "prompt" ? "Prompt" : input.type === "skill" ? "Skill" : "Workflow";
  return {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    name: input.title,
    headline: input.title,
    description: input.summary,
    url: absoluteUrl(env, `/prompt/${input.slug}`),
    genre: input.hub ?? kind,
    additionalType: kind,
    inLanguage: input.language,
    isAccessibleForFree: input.free,
    keywords: input.tags.join(", "),
    publisher: { "@type": "Organization", name: SITE_NAME, url: absoluteUrl(env, "/") },
    author: {
      "@type": "Person",
      name: input.author.name,
      ...(input.author.path ? { url: absoluteUrl(env, input.author.path) } : {}),
    },
  };
}
