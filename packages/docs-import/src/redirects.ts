import { normalizePublicDocsPathname } from "@doxahq/contracts/docs-prerender";

import { withoutDocsPrefix } from "./paths";
import type { ImportReport } from "./report";
import type { PagePlan } from "./site-plan";
import type { ConvertedRedirect } from "./types";

/** The limits of `redirects` in the Doxa site config. */
const MAX_REDIRECTS = 1_000;
const MAX_PATH_CHARACTERS = 512;

/** A redirect of the source, or a page that got another path. Both sides can end in `/*`. */
export interface SourceRedirect {
  from: string;
  to: string;
  /** The config file, for the report. */
  sourcePath: string;
}

/**
 * The redirects that the new site needs, and all paths that they answer. A page
 * wins over a redirect, so a redirect from the path of a page goes away.
 */
export function buildRedirects(
  sources: readonly SourceRedirect[],
  pages: readonly PagePlan[],
  report: ImportReport,
): { redirects: ConvertedRedirect[]; oldPaths: string[] } {
  const pagePaths = new Set(pages.map((page) => page.href.toLowerCase()));
  const hrefs = new Map(pages.flatMap((page) => page.oldPaths.map((path) => [path.toLowerCase(), page.href] as const)));
  const byFrom = new Map<string, ConvertedRedirect>();
  const oldPaths = new Set<string>();
  const skip = (source: SourceRedirect, message: string) =>
    report.skipped.add({ sourcePath: source.sourcePath, href: null, detail: `${source.from} → ${source.to}`, message });

  for (const source of sources) {
    const oldFrom = normalizePath(source.from);
    const to = normalizePath(source.to);
    if (!oldFrom || !to) {
      skip(source, "Doxa cannot read this redirect.");
      continue;
    }
    const from = withoutDocsPrefix(oldFrom);
    const target = hrefs.get(to.toLowerCase()) ?? withoutDocsPrefix(to);
    const isWildcard = from.endsWith("/*");
    if (!isWildcard) oldPaths.add(oldFrom);
    if (from === target || pagePaths.has(from.toLowerCase()) || byFrom.has(from.toLowerCase())) continue;
    byFrom.set(from.toLowerCase(), { from, to: target });
  }

  const loops = [...byFrom].filter(([, redirect]) => isLoop(redirect, byFrom, pagePaths));
  for (const [key] of loops) byFrom.delete(key);
  const redirects = [...byFrom.values()];
  if (redirects.length > MAX_REDIRECTS) {
    for (const redirect of redirects.splice(MAX_REDIRECTS)) skip({ ...redirect, sourcePath: "" }, "A Doxa site can have 1,000 redirects.");
  }
  return { redirects, oldPaths: [...oldPaths] };
}

function normalizePath(path: string): string | null {
  const isWildcard = path.endsWith("/*");
  const base = `/${(isWildcard ? path.slice(0, -2) : path).replace(/^\/+/, "").replace(/[?#].*$/, "")}`;
  if (base.includes("*") || base.includes("//") || path.length > MAX_PATH_CHARACTERS) return null;
  try {
    const normalized = normalizePublicDocsPathname(base);
    if (normalizePublicDocsPathname(normalized) !== normalized) return null;
    return isWildcard ? (normalized === "/" ? "/*" : `${normalized}/*`) : normalized;
  } catch {
    return null;
  }
}

function isLoop(start: ConvertedRedirect, byFrom: ReadonlyMap<string, ConvertedRedirect>, pagePaths: ReadonlySet<string>): boolean {
  if (start.from.endsWith("/*")) {
    // A target below its own source grows with each step.
    const source = start.from.slice(0, -1).toLowerCase();
    return start.to.toLowerCase().startsWith(source) && !pagePaths.has(start.to.toLowerCase());
  }
  let current = start;
  for (let hops = 0; hops < 10; hops += 1) {
    const key = current.to.toLowerCase();
    if (pagePaths.has(key)) return false;
    const next = byFrom.get(key);
    if (!next) return false;
    if (next === start) return true;
    current = next;
  }
  return true;
}
