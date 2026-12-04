import { normalizeDocsBasePath } from "@doxahq/contracts/docs-public-url";
import { normalizeDocsHostname } from "./hostname";

/** Where a customer wants their docs: on a hostname, or on a path of one. */
export interface DocsAddress {
  hostname: string;
  /** `/docs` for `example.com/docs`. Null for a whole hostname. */
  basePath: string | null;
}

/**
 * Reads `docs.example.com`, `example.com/docs` and the same with `https://`.
 * Null when a part is invalid. The path is never dropped: without it,
 * `example.com/docs` would connect all of `example.com`.
 */
export function parseDocsAddress(input: string): DocsAddress | null {
  const address = input.trim().replace(/^https?:\/\//i, "");
  const pathStart = address.indexOf("/");
  const host = pathStart === -1 ? address : address.slice(0, pathStart);
  const path = pathStart === -1 ? "" : address.slice(pathStart);

  const hostname = normalizeDocsHostname(host);
  if (!hostname) return null;
  if (/^\/*$/.test(path)) return { hostname, basePath: null };
  const basePath = normalizeDocsBasePath(path);
  return basePath ? { hostname, basePath } : null;
}
