import { createMemoryHistory } from "@tanstack/react-router";
import { describe, expect, test } from "vitest";

import { createRouter } from "@/src/router";

import { createBasePathRewrite } from "./base-path-rewrite";
import { requireDocsPageData } from "./docs-page-route";

/** The HTTP answer of the router for a page request that the content redirects. */
function redirectResponse(
  target: string,
  url: string,
  basePath = ""
): Response {
  const router = createRouter();
  router.update({
    ...router.options,
    rewrite: createBasePathRewrite(basePath),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  try {
    requireDocsPageData(
      { type: "redirect", href: target, status: 308 },
      router.latestLocation
    );
  } catch (redirect) {
    return router.resolveRedirect(
      redirect as Parameters<typeof router.resolveRedirect>[0]
    );
  }
  throw new Error("Expected a redirect.");
}

describe("a redirect of a docs page", () => {
  test.each([
    ["/new", "/old", "/new"],
    ["/", "/old", "/"],
    ["/guides/Setup_1", "/old?utm_source=x&page=2#top", "/guides/Setup_1?utm_source=x&page=2#top"],
    ["/new", "/old?demo=true", "/new?demo=true"],
    ["/café/a b", "/old", "/caf%C3%A9/a%20b"],
    ["/new/$slug/{x}", "/old", "/new/%24slug/%7Bx%7D"],
  ])("answers 308 to %s for %s", (target, url, location) => {
    const response = redirectResponse(target, url);
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(location);
  });

  test("keeps the base path of a site on a subpath", () => {
    const response = redirectResponse("/new", "/docs/old?tab=npm", "/docs");
    expect(response.headers.get("location")).toBe("/docs/new?tab=npm");
  });
});
