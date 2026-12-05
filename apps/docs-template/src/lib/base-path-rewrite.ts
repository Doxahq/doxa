import {
  stripDocsBasePath,
  withDocsBasePath,
} from "@doxahq/contracts/docs-public-url";
import type { LocationRewrite } from "@tanstack/react-router";

/**
 * Keeps the base path out of the router: routes, loaders and `useLocation` see
 * `/guide`, and the address bar and every link have `/docs/guide`.
 *
 * The router's own `basepath` option cannot do this, because TanStack Start
 * sets it at build time.
 */
export function createBasePathRewrite(
  basePath: string
): LocationRewrite | undefined {
  if (!basePath) return undefined;
  return {
    input: ({ url }) => {
      url.pathname = stripDocsBasePath(basePath, url.pathname) ?? url.pathname;
      return url;
    },
    output: ({ url }) => {
      url.pathname = withDocsBasePath(basePath, url.pathname);
      return url;
    },
  };
}
