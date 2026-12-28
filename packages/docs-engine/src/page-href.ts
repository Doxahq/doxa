/**
 * A page href from a route or from an agent's filename. Only the extensions of
 * page sources go: `/guides/node.js` is a page address of its own, and the
 * readers keep it.
 */
export function normalizeHref(value: string): string {
  const clean = value
    .replace(/\\/g, "/")
    .replace(/\.mdx?$/i, "")
    .replace(/\/index$/i, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
  return clean ? `/${clean}` : "/";
}

/**
 * The first page whose address differs from an earlier one only by case, or
 * null. Such pages are two files in storage but read as one address, and a
 * case-insensitive disk keeps only one of them in an export.
 */
export function findPageCaseConflict(
  hrefs: Iterable<string>,
): { href: string; conflictsWith: string } | null {
  const seen = new Map<string, string>();
  for (const value of hrefs) {
    const href = normalizeHref(value);
    const conflictsWith = seen.get(href.toLowerCase());
    if (conflictsWith !== undefined && conflictsWith !== href) {
      return { href, conflictsWith };
    }
    seen.set(href.toLowerCase(), href);
  }
  return null;
}
