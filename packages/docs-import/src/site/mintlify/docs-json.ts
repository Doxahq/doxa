import { isRecord } from "../../text";
import { repositoryNavigation, type NavigationEntry } from "./navigation";

/** Settings of `docs.json` that the converter reads, copied as the site gives them. */
const COPIED = ["$schema", "theme", "name", "description", "colors", "icons", "banner", "api", "openapi"] as const;
/** Settings that hold links: their page links become repository links. */
const LINKED = ["navbar", "footer"] as const;
const MAX_DEPTH = 8;

export interface DocsJsonInput {
  nav: NavigationEntry;
  docsConfig: Record<string, unknown>;
  /** The file path of a page href, without the extension. Null for a page that the reader did not copy. */
  pathOf(href: string): string | null;
  /** A link as the repository writes it. */
  link(href: string): string;
  /** The token of an image address, or null to keep the address. */
  image(address: string): string | null;
  /** Addresses that answered with another page. They come after the redirects of the config. */
  redirects?: readonly { source: string; destination: string }[];
}

/** The `docs.json` of the repository, rebuilt from the manifest navigation and the site config. */
export function buildDocsJson({ nav, docsConfig, pathOf, link, image, redirects = [] }: DocsJsonInput): string {
  const pairs: [string, unknown][] = [];
  for (const key of COPIED) if (docsConfig[key] !== undefined) pairs.push([key, docsConfig[key]]);
  const allRedirects = [...(Array.isArray(docsConfig.redirects) ? docsConfig.redirects : []), ...redirects];
  if (allRedirects.length > 0) pairs.push(["redirects", allRedirects]);
  const logo = brandingImages(docsConfig.logo, image, ["light", "dark"]);
  if (logo !== undefined) pairs.push(["logo", logo]);
  const favicon = brandingImages(docsConfig.favicon, image, ["light", "dark"]);
  if (favicon !== undefined) pairs.push(["favicon", favicon]);
  pairs.push(["navigation", repositoryNavigation(nav, pathOf, link)]);
  for (const key of LINKED) if (docsConfig[key] !== undefined) pairs.push([key, withLinks(docsConfig[key], link, 0)]);
  return `${JSON.stringify(Object.fromEntries(pairs), null, 2)}\n`;
}

/** `logo: "url"` or `logo: { light, dark, href }`: each image address becomes its token. */
function brandingImages(value: unknown, image: (address: string) => string | null, keys: readonly string[]): unknown {
  if (typeof value === "string") return image(value) ?? value;
  if (!isRecord(value)) return undefined;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, keys.includes(key) && typeof item === "string" ? (image(item) ?? item) : item]));
}

function withLinks(value: unknown, link: (href: string) => string, depth: number): unknown {
  if (depth > MAX_DEPTH) return null;
  if (Array.isArray(value)) return value.map((item) => withLinks(item, link, depth + 1));
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, (key === "href" || key === "url") && typeof item === "string" ? link(item) : withLinks(item, link, depth + 1)]),
  );
}
