/** Chat sites a reviewer can open a prompt in. Each takes the prompt in a `q` query value. */
export const TRY_TARGETS = [
  { id: "claude", label: "Claude", base: "https://claude.ai/new", param: "q" },
  { id: "chatgpt", label: "ChatGPT", base: "https://chatgpt.com/", param: "q" },
  { id: "perplexity", label: "Perplexity", base: "https://www.perplexity.ai/search", param: "q" },
  { id: "grok", label: "Grok", base: "https://grok.com/", param: "q" },
] as const;

export type TryTarget = (typeof TRY_TARGETS)[number];

/** Longest encoded prompt put in a link; longer ones open the site empty and rely on the copy. */
export const TRY_LINK_LIMIT = 6000;

export function tryUrl(target: Pick<TryTarget, "base" | "param">, text: string): { href: string; prefilled: boolean } {
  const url = new URL(target.base);
  const encoded = encodeURIComponent(text);
  if (encoded.length > TRY_LINK_LIMIT) return { href: url.href, prefilled: false };
  url.searchParams.set(target.param, text);
  return { href: url.href, prefilled: true };
}
