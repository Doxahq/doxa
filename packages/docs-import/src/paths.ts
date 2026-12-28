import { DOCS_PAGE_SLUG_PATTERN } from "@doxahq/contracts";

/**
 * Paths that the Doxa docs host answers itself, so a page there can never open.
 * `/docs/*` is not in the list: the host sends it to `/*` first, and
 * `PagePathAllocator` drops that segment.
 */
const RESERVED_PATH = /^\/(?:api\/(?:search|echo)(?:\/.*)?|assets\/.*|_doxa(?:\/.*)?|(?:llms|llms-full|robots)\.txt|sitemap\.xml|health\.json|favicon\.ico)$/i;

export interface AllocatedPath {
  href: string;
  /** Why the page could not keep its URL. */
  change?: "reserved" | "illegal" | "duplicate";
}

/** Gives each page a legal path that no other page has. A page keeps its old path when that is possible. */
export class PagePathAllocator {
  private readonly taken = new Set<string>();

  allocate(oldPath: string): AllocatedPath {
    const path = withoutDocsPrefix(oldPath);
    let href = legalPath(path);
    let change: AllocatedPath["change"] = href === path ? undefined : "illegal";
    if (RESERVED_PATH.test(href)) {
      href = afterReserved(href);
      change = "reserved";
    }
    const base = href;
    for (let count = 1; this.taken.has(href.toLowerCase()); count += 1) {
      href = `${base === "/" ? "/index" : base}-${count}`;
      change ??= "duplicate";
    }
    this.taken.add(href.toLowerCase());
    return change ? { href, change } : { href };
  }
}

/** The path that the docs host shows for `/docs/guide`: it sends that to `/guide`. */
export function withoutDocsPrefix(path: string): string {
  return path.replace(/^(?:\/docs)+(?=\/.)/i, "");
}

function afterReserved(href: string): string {
  const [, first = "", ...rest] = href.split("/");
  return rest.length > 0 ? `/${first.replace(/^_+/, "")}-pages/${rest.join("/")}` : `/${first.replace(/\./g, "-")}`;
}

function legalPath(path: string): string {
  const slug = path.replace(/^\/+|\/+$/g, "");
  if (!slug) return "/";
  if (DOCS_PAGE_SLUG_PATTERN.test(slug)) return `/${slug}`;
  const segments = slug.split("/").map(legalSegment).filter(Boolean);
  const legal = segments.join("/").slice(0, 380).replace(/[^A-Za-z0-9_~-]+$/, "");
  return DOCS_PAGE_SLUG_PATTERN.test(legal) ? `/${legal}` : "/page";
}

function legalSegment(segment: string): string {
  return segment
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\.mdx?$/i, "")
    .replace(/[^A-Za-z0-9._~-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[^A-Za-z0-9]+/, "")
    .replace(/[.-]+$/, "");
}
