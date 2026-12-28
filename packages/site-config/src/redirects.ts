import { normalizePublicDocsPathname } from "@doxahq/contracts/docs-prerender";

/** One moved path. Both sides can end in `/*`: see `docs/current/docs-redirects.md`. */
export interface DocsRedirect {
  from: string;
  to: string;
}

export const REDIRECT_WILDCARD = "/*";
/** A chain this long is a mistake, for example a wildcard that grows forever. */
const MAX_REDIRECT_HOPS = 10;

interface RedirectIndex {
  exact: Map<string, string>;
  exactLowerCase: Map<string, string>;
  /** Keyed by the path before `/*`. The key of a plain `/*` is empty. */
  wildcard: Map<string, string>;
  wildcardLowerCase: Map<string, string>;
}

/**
 * A docs server matches the same list for every missing path, so the index is
 * built once per list. A list must not change after its first use.
 */
const indexes = new WeakMap<readonly DocsRedirect[], RedirectIndex>();

/**
 * Where one redirect leads for `href`, or null when none matches.
 *
 * An exact path wins over a wildcard, and the longest wildcard wins over a
 * shorter one. `/old/*` also matches `/old`. The same case wins over another
 * case.
 */
export function matchDocsRedirect(
  redirects: readonly DocsRedirect[] | undefined,
  href: string,
): string | null {
  if (!redirects?.length) return null;
  const path = requestedPath(href);
  if (path === null) return null;
  const target = findTarget(indexOf(redirects), path);
  if (target === null || target === path) return null;
  return isServablePath(target) ? target : null;
}

/**
 * Follows redirects from `href` to the last target, so a reader gets one
 * redirect and not a chain. It stops at the first page. Null when no redirect
 * matches, or when the redirects form a loop.
 */
export function resolveDocsRedirect(
  redirects: readonly DocsRedirect[] | undefined,
  href: string,
  isPage: (href: string) => boolean,
): string | null {
  const visited = new Set([requestedPath(href)]);
  let target: string | null = null;
  let next = matchDocsRedirect(redirects, href);
  while (next !== null) {
    if (visited.has(next) || visited.size > MAX_REDIRECT_HOPS) return null;
    visited.add(next);
    target = next;
    next = isPage(target) ? null : matchDocsRedirect(redirects, target);
  }
  return target;
}

/** True when the redirects lead from this source back to itself. */
export function isRedirectLoop(
  redirects: readonly DocsRedirect[],
  from: string,
): boolean {
  // Any path below a wildcard shows its loop. This one matches no real entry.
  const start = from.endsWith(REDIRECT_WILDCARD)
    ? `${withoutWildcard(from)}/doxa-loop-check`
    : from;
  let next = matchDocsRedirect(redirects, start);
  for (let hops = 0; next !== null && hops < MAX_REDIRECT_HOPS; hops++) {
    if (next === start) return true;
    next = matchDocsRedirect(redirects, next);
  }
  return false;
}

export function withoutWildcard(path: string): string {
  return path.slice(0, -REDIRECT_WILDCARD.length);
}

function indexOf(redirects: readonly DocsRedirect[]): RedirectIndex {
  const existing = indexes.get(redirects);
  if (existing) return existing;
  const index: RedirectIndex = {
    exact: new Map(),
    exactLowerCase: new Map(),
    wildcard: new Map(),
    wildcardLowerCase: new Map(),
  };
  for (const { from, to } of redirects) {
    if (from.endsWith(REDIRECT_WILDCARD)) {
      const prefix = withoutWildcard(from);
      setFirst(index.wildcard, prefix, to);
      setFirst(index.wildcardLowerCase, prefix.toLowerCase(), to);
    } else {
      setFirst(index.exact, from, to);
      setFirst(index.exactLowerCase, from.toLowerCase(), to);
    }
  }
  indexes.set(redirects, index);
  return index;
}

function setFirst(map: Map<string, string>, key: string, value: string): void {
  if (!map.has(key)) map.set(key, value);
}

function findTarget(index: RedirectIndex, path: string): string | null {
  const exact =
    index.exact.get(path) ?? index.exactLowerCase.get(path.toLowerCase());
  if (exact !== undefined) return exact;

  const base = path === "/" ? "" : path;
  for (let end = base.length; end >= 0; end = parentEnd(base, end)) {
    const prefix = base.slice(0, end);
    const target =
      index.wildcard.get(prefix) ??
      index.wildcardLowerCase.get(prefix.toLowerCase());
    if (target === undefined) continue;
    return target.endsWith(REDIRECT_WILDCARD)
      ? withoutWildcard(target) + base.slice(end) || "/"
      : target;
  }
  return null;
}

/** The end of the parent of `path.slice(0, end)`, or -1 above the root. */
function parentEnd(path: string, end: number): number {
  return end === 0 ? -1 : path.lastIndexOf("/", end - 1);
}

/**
 * A visitor controls this path, and a wildcard copies its rest into the
 * target. Repeated slashes and backslashes collapse, so the target can never
 * become another host such as `//example.com`.
 */
function requestedPath(href: string): string | null {
  try {
    const decoded = decodeURIComponent(href.split(/[?#]/, 1)[0]);
    const path = `/${decoded}`.replace(/[\\/]+/g, "/").replace(/\/$/, "");
    return path || "/";
  } catch {
    return null;
  }
}

/** The renderer refuses a target that is not a normalized local path. */
function isServablePath(path: string): boolean {
  try {
    return normalizePublicDocsPathname(path) === path;
  } catch {
    return false;
  }
}
