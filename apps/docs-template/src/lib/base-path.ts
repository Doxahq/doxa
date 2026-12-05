import type { DocsRequestContext } from "@/src/runtime/request-context";
import { withDocsBasePath } from "@doxahq/contracts/docs-public-url";
import {
  createIsomorphicFn,
  getGlobalStartContext,
} from "@tanstack/react-start";

/**
 * The base path of a site on a subpath (`/docs` of `https://example.com/docs`),
 * or an empty string for a site at the domain root.
 *
 * One renderer build serves every site, so the base path belongs to the
 * request, not to the build: the server reads it from the request context, and
 * the browser from the `<html>` tag (`basePathAttributes`).
 *
 * Inside the app every path is without it. The router adds it to links
 * (`base-path-rewrite.ts`). Code that writes a URL itself, such as an image
 * source or a `fetch`, uses `withBasePath`.
 */
export const readBasePath: () => string = createIsomorphicFn()
  .server(readRequestBasePath)
  .client(() => document.documentElement.dataset.basePath ?? "");

/** The attribute of the `<html>` tag that gives the browser the base path. */
export function basePathAttributes(
  basePath: string
): { "data-base-path"?: string } {
  return basePath ? { "data-base-path": basePath } : {};
}

/**
 * The URL of `path` on this site. A root-relative path gets the base path.
 * Any other URL, such as `https://…`, `//host` or `#id`, stays.
 */
export function withBasePath(path: string): string {
  return isSitePath(path) ? withDocsBasePath(readBasePath(), path) : path;
}

function isSitePath(path: string): boolean {
  return path.startsWith("/") && !path.startsWith("//");
}

function readRequestBasePath(): string {
  let context: DocsRequestContext | undefined;
  try {
    context = getGlobalStartContext();
  } catch {
    // Outside a Start request, such as in a unit test, there is no site.
  }
  return context?.basePath ?? "";
}
