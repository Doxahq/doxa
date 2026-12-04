import { describe, expect, test } from "vitest";

import { createRobotsResponse } from "./robots";

describe("createRobotsResponse", () => {
  test.each(["https://docs.acme.com", "https://acme.doxa.page"])(
    "allows crawlers and names the sitemap of %s",
    async (origin) => {
      const response = createRobotsResponse(new Request(`${origin}/robots.txt`));

      expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(await response.text()).toBe(
        `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`
      );
    }
  );

  test("names the sitemap below the base path of a site on a subpath", async () => {
    const response = createRobotsResponse(
      new Request("https://example.com/docs/robots.txt"),
      { basePath: "/docs" }
    );

    expect(await response.text()).toContain(
      "Sitemap: https://example.com/docs/sitemap.xml\n"
    );
  });
});
