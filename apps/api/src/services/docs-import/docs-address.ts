import type { SiteAddress } from "@doxahq/docs-import/site-address";

/**
 * The places where the docs of a pasted URL can start, the most likely first.
 * The pasted page is one of the imported pages, so what stands before its path
 * is the start of the docs: `https://acme.com/docs/guides/one` → `/docs`.
 */
export function possibleAddresses(siteUrl: string, paths: readonly string[]): SiteAddress[] {
  const { origin, pathname } = new URL(siteUrl);
  const path = decodePath(pathname).replace(/\/+$/, "");
  const page = paths
    .filter((candidate) => candidate !== "/" && path.endsWith(candidate))
    .reduce((longest, candidate) => (candidate.length > longest.length ? candidate : longest), "");
  const bases = [path.slice(0, path.length - page.length), path, "", "/docs"];
  return [...new Set(bases)].map((basePath) => ({ origin, basePath }));
}

/** The address after the redirects of the site: another host, or another start of the docs. */
export function answeredAddress(address: SiteAddress, href: string, answeredUrl: string): SiteAddress {
  const { origin, pathname } = new URL(answeredUrl);
  const path = decodePath(pathname).replace(/\/+$/, "");
  if (href === "/") return origin === address.origin ? address : { origin, basePath: path };
  return path.endsWith(href) ? { origin, basePath: path.slice(0, path.length - href.length) } : address;
}

function decodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
