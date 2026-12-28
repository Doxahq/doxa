import { describe, expect, it } from "vitest";
import {
  matchDocsRedirect,
  parseSiteConfigLenient,
  parseSiteConfigStrict,
  resolveDocsRedirect,
  resolveSiteConfig,
  siteConfigJsonSchema,
  toClientSiteConfig,
  validateSiteConfigLinks,
  type DocsRedirect,
} from "../src";

function issuesOf(redirects: unknown): string[] {
  const result = parseSiteConfigStrict({ redirects });
  return result.ok ? [] : result.issues.map(({ path, code }) => `${path} ${code}`);
}

describe("the redirects setting", () => {
  it("is absent unless a config sets it", () => {
    expect("redirects" in resolveSiteConfig({})).toBe(false);
  });

  it("stores decoded paths without a trailing slash", () => {
    const config = resolveSiteConfig({
      redirects: [
        { from: " /Old_Guide/ ", to: "/caf%C3%A9" },
        { from: "/v1/*", to: "/v2/*" },
        { from: "/*", to: "/" },
      ],
    });
    expect(config.redirects).toEqual([
      { from: "/Old_Guide", to: "/café" },
      { from: "/v1/*", to: "/v2/*" },
      { from: "/*", to: "/" },
    ]);
    expect(resolveSiteConfig(config).redirects).toEqual(config.redirects);
  });

  it("never reaches the browser", () => {
    const config = resolveSiteConfig({ redirects: [{ from: "/a", to: "/b" }] });
    expect("redirects" in toClientSiteConfig(config)).toBe(false);
  });

  it.each([
    "old",
    "https://example.com/a",
    "//example.com",
    "/a//b",
    "/a?x=1",
    "/a#b",
    "/a/../b",
    "/a/%2e%2e/b",
    "/a%2Fb",
    "/a\\b",
    "/%E0%A4%A",
    "/100%25",
  ])("rejects the path %s on both sides", (path) => {
    expect(issuesOf([{ from: path, to: "/b" }])).toEqual(["/redirects/0/from invalid_redirect_path"]);
    expect(issuesOf([{ from: "/b", to: path }])).toEqual(["/redirects/0/to invalid_redirect_path"]);
  });

  it("asks for a value in an empty field", () => {
    expect(issuesOf([{ from: "", to: "/b" }])).toEqual(["/redirects/0/from required"]);
  });

  it("allows a wildcard only at the end, and in the target only with one in the source", () => {
    expect(issuesOf([{ from: "/a/*/b", to: "/b" }])).toEqual(["/redirects/0/from invalid_redirect_wildcard"]);
    expect(issuesOf([{ from: "/a*", to: "/b" }])).toEqual(["/redirects/0/from invalid_redirect_wildcard"]);
    expect(issuesOf([{ from: "/a", to: "/b/*" }])).toEqual(["/redirects/0/to invalid_redirect_wildcard"]);
    expect(issuesOf([{ from: "/a/*", to: "/b" }])).toEqual([]);
  });

  it("rejects a repeated source and a redirect to itself", () => {
    expect(
      issuesOf([
        { from: "/a", to: "/b" },
        { from: "/a/", to: "/c" },
      ]),
    ).toEqual(["/redirects/1/from duplicate_redirect"]);
    expect(issuesOf([{ from: "/a", to: "/a/" }])).toEqual(["/redirects/0/to redirect_to_itself"]);
  });

  it("keeps two sources that differ only in case", () => {
    expect(
      issuesOf([
        { from: "/API", to: "/reference" },
        { from: "/api", to: "/intro" },
      ]),
    ).toEqual([]);
  });

  it("rejects loops, with and without wildcards", () => {
    expect(
      issuesOf([
        { from: "/a", to: "/b" },
        { from: "/b", to: "/c" },
        { from: "/c", to: "/a" },
        { from: "/x", to: "/a" },
      ]),
    ).toEqual(["/redirects/0/to redirect_loop", "/redirects/1/to redirect_loop", "/redirects/2/to redirect_loop"]);
    expect(
      issuesOf([
        { from: "/a/*", to: "/b/*" },
        { from: "/b/*", to: "/a/*" },
      ]),
    ).toHaveLength(2);
  });

  it("holds 1,000 realistic redirects and refuses one more", () => {
    const list = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        from: `/old-documentation/products/platform/guides/how-to-configure-the-feature-number-${index}-in-detail`,
        to: `/documentation/platform/guides/how-to-configure-the-feature-number-${index}-in-more-detail`,
      }));
    expect(issuesOf(list(1000))).toEqual([]);
    expect(issuesOf(list(1001))).toEqual(["/redirects too_many_items"]);
  });

  it("drops only the invalid entries in lenient parsing", () => {
    const result = parseSiteConfigLenient({
      name: "Docs",
      redirects: [{ from: "/a", to: "/b" }, { from: "bad", to: "/b" }, { from: "/c", to: "/d" }],
    });
    expect(result.config.name).toBe("Docs");
    expect(result.config.redirects).toEqual([{ from: "/a", to: "/b" }, { from: "/c", to: "/d" }]);
  });

  it("is in the JSON schema for editors", () => {
    expect(siteConfigJsonSchema()).toMatchObject({
      properties: {
        redirects: {
          type: "array",
          maxItems: 1000,
          items: { required: ["from", "to"], additionalProperties: false },
        },
      },
    });
  });
});

describe("matchDocsRedirect", () => {
  const redirects: DocsRedirect[] = [
    { from: "/old", to: "/new" },
    { from: "/API", to: "/upper" },
    { from: "/api", to: "/lower" },
    { from: "/guides/*", to: "/learn/*" },
    { from: "/guides/advanced/*", to: "/expert" },
    { from: "/café", to: "/coffee" },
  ];

  it.each([
    ["/old", "/new"],
    ["/old/", "/new"],
    ["/OLD", "/new"],
    ["/old?tab=1#top", "/new"],
    ["/API", "/upper"],
    ["/api", "/lower"],
    ["/guides", "/learn"],
    ["/guides/Setup/a", "/learn/Setup/a"],
    ["/Guides/setup", "/learn/setup"],
    ["/guides/advanced/x", "/expert"],
    ["/caf%C3%A9", "/coffee"],
    ["/guidesx", null],
    ["/none", null],
    ["/%E0%A4%A", null],
  ])("%s -> %s", (href, target) => {
    expect(matchDocsRedirect(redirects, href)).toBe(target);
  });

  it("matches nothing without redirects", () => {
    expect(matchDocsRedirect(undefined, "/old")).toBeNull();
    expect(matchDocsRedirect([], "/old")).toBeNull();
  });

  it("does not answer the path that was asked for", () => {
    expect(matchDocsRedirect([{ from: "/Guide", to: "/guide" }], "/guide")).toBeNull();
  });

  it.each(["/go//example.com", "/go/\\example.com", "/go/%5Cexample.com", "/go/%2F%2Fexample.com"])(
    "never leaves the site: %s",
    (href) => {
      expect(matchDocsRedirect([{ from: "/go/*", to: "/*" }], href)).toBe("/example.com");
    },
  );

  it("drops a target that the renderer cannot serve", () => {
    expect(matchDocsRedirect([{ from: "/go/*", to: "/*" }], "/go/a%3Fb")).toBeNull();
    expect(matchDocsRedirect([{ from: "/go/*", to: "/*" }], "/go/..%2Fb")).toBeNull();
  });
});

describe("resolveDocsRedirect", () => {
  const noPage = () => false;

  it("resolves a chain in one step and stops at a page", () => {
    const redirects = [
      { from: "/a", to: "/b" },
      { from: "/b", to: "/c" },
    ];
    expect(resolveDocsRedirect(redirects, "/a", noPage)).toBe("/c");
    expect(resolveDocsRedirect(redirects, "/a", (href) => href === "/b")).toBe("/b");
  });

  it("answers null for a loop and for a wildcard that only grows", () => {
    expect(
      resolveDocsRedirect([{ from: "/a", to: "/b" }, { from: "/b", to: "/a" }], "/a", noPage),
    ).toBeNull();
    const growing = [{ from: "/*", to: "/docs/*" }];
    expect(resolveDocsRedirect(growing, "/missing", noPage)).toBeNull();
    expect(resolveDocsRedirect(growing, "/guide", (href) => href === "/docs/guide")).toBe("/docs/guide");
  });
});

describe("redirect warnings", () => {
  it("warns about a source that is a page and a target that nothing answers", () => {
    const config = resolveSiteConfig({
      redirects: [
        { from: "/intro", to: "/guide" },
        { from: "/old", to: "/missing" },
        { from: "/older", to: "/chain" },
        { from: "/chain", to: "/guide" },
        { from: "/v1/*", to: "/v2/*" },
      ],
    });
    expect(
      validateSiteConfigLinks(config, ["/intro", "/guide"]).map(({ path, code }) => `${path} ${code}`),
    ).toEqual(["/redirects/0/from redirect_from_page", "/redirects/1/to link_target_not_found"]);
  });
});
