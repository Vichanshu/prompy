/**
 * Adds a `notice` or `error` to a page address that may already have a query string
 * (for example `/search?tab=jobs`), keeping what is there and dropping any earlier
 * `notice` or `error`. Pure, so it is tested directly. Only the address's own path and
 * query are used; the value is encoded.
 */
export function withParam(page: string, key: "notice" | "error", value: string): string {
  const at = page.indexOf("?");
  const path = at < 0 ? page : page.slice(0, at);
  const params = new URLSearchParams(at < 0 ? "" : page.slice(at + 1));
  params.delete("notice");
  params.delete("error");
  params.set(key, value);
  return `${path}?${params.toString()}`;
}
