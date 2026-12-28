import { DOCS_IMPORT_LIMITS, type DocsImportUrlCheck, type DocsImportUrlResult } from "@doxahq/contracts/docs-import";
import { normalizeHref } from "@doxahq/docs-engine";
import { resolveDocsRedirect, type DocsRedirect } from "@doxahq/site-config";

/**
 * Opens each old URL on the new site, by the rules of the docs renderer: a
 * page wins over a redirect, and a path below `/docs` that has neither opens
 * without that prefix.
 */
export function checkOldUrls(input: {
  /** Paths or full URLs. */
  urls: readonly string[];
  /** Page addresses of the published version. */
  pages: readonly string[];
  redirects: readonly DocsRedirect[] | undefined;
  /** The check before this one. A person can have accepted its missing URLs. */
  previous: DocsImportUrlCheck | null;
  now: Date;
}): DocsImportUrlCheck {
  const pages = new Set(input.pages.map(normalizeHref));
  const isPage = (href: string) => href === "/" || pages.has(normalizeHref(href));
  const paths = [...new Set(input.urls.map(oldUrlPath).filter((path) => path !== null))];
  const open = (path: string): Omit<DocsImportUrlResult, "from"> | null => {
    if (isPage(path)) return { result: "page", to: normalizeHref(path) };
    const target = resolveDocsRedirect(input.redirects, path, isPage);
    return target !== null && isPage(target) ? { result: "redirect", to: target } : null;
  };
  const results = paths.map((from): DocsImportUrlResult => ({
    from,
    ...(open(from) ?? open(withoutDocsPrefix(from)) ?? { result: "missing", to: null }),
  }));
  const missing = results.filter(({ result }) => result === "missing");
  const { previous } = input;
  const isStillAccepted = previous?.acceptedAt !== undefined && missing.length <= previous.missingCount;
  return {
    checkedAt: input.now.toISOString(),
    total: results.length,
    missingCount: missing.length,
    results: [...missing, ...results.filter(({ result }) => result !== "missing")].slice(0, DOCS_IMPORT_LIMITS.maxReportItems),
    ...(isStillAccepted ? { acceptedAt: previous.acceptedAt } : {}),
  };
}

/** The decoded path of a path or a full URL, or null when the text is neither. */
export function oldUrlPath(value: string): string | null {
  try {
    const { protocol, pathname } = new URL(value, "https://docs.invalid");
    if (protocol !== "https:" && protocol !== "http:") return null;
    const path = decodeURIComponent(pathname).replace(/\/{2,}/g, "/");
    return path.length > 1 ? path.replace(/\/$/, "") : "/";
  } catch {
    return null;
  }
}

function withoutDocsPrefix(path: string): string {
  if (path === "/docs") return "/";
  return path.startsWith("/docs/") ? path.slice("/docs".length) : path;
}
