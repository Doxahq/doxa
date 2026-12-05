import { describe, expect, test } from "vitest";
import {
  createDocsProxyHostname,
  docsBasePathOf,
  docsPublicUrl,
  isDocsProxyHostname,
  isDocsSiteUrl,
  normalizeDocsBasePath,
  stripDocsBasePath,
  withDocsBasePath,
} from "@doxahq/contracts/docs-public-url";
import { docsSiteUrlSchema } from "@doxahq/contracts";

describe("docs base path", () => {
  test.each([
    ["docs", "/docs"],
    ["/docs/", "/docs"],
    [" /help/center ", "/help/center"],
  ])("normalizes %j", (input, expected) => {
    expect(normalizeDocsBasePath(input)).toBe(expected);
  });

  test.each(["", "/", "//", "/docs//guide", "/../admin", "/_doxa", "/docs?x=1", "/a b", "/%2e", `/${"a".repeat(128)}`])(
    "rejects %j",
    (input) => {
      expect(normalizeDocsBasePath(input)).toBeNull();
    },
  );

  test("adds and removes the base path, and a root site has none", () => {
    for (const path of ["/", "/guide", "/docs", "/assets/a.png"]) {
      for (const basePath of ["", "/docs", "/help/center"]) {
        expect(
          stripDocsBasePath(basePath, withDocsBasePath(basePath, path)),
        ).toBe(path);
      }
    }
    expect(withDocsBasePath("/docs", "/")).toBe("/docs");
    expect(stripDocsBasePath("/docs", "/docs/")).toBe("/");
  });

  test("a path that only starts with the same letters is outside the site", () => {
    expect(stripDocsBasePath("/docs", "/docs-old/guide")).toBeNull();
    expect(stripDocsBasePath("/docs", "/")).toBeNull();
  });
});

describe("docs site URL", () => {
  test.each(["https://acme.doxa.page", "http://acme.localhost:3002", "https://example.com/docs"])(
    "accepts %j",
    (value) => {
      expect(isDocsSiteUrl(value)).toBe(true);
      expect(docsSiteUrlSchema.safeParse(value).success).toBe(true);
    },
  );

  test.each([
    "https://example.com/",
    "https://example.com/docs/",
    "https://example.com/docs?x=1",
    "https://example.com/docs#a",
    "https://user@example.com/docs",
    "javascript:alert(1)",
    "example.com/docs",
  ])("rejects %j", (value) => {
    expect(isDocsSiteUrl(value)).toBe(false);
  });

  test("builds the absolute URL of a page", () => {
    expect(docsBasePathOf("https://example.com")).toBe("");
    expect(docsBasePathOf("https://example.com/docs")).toBe("/docs");
    expect(docsPublicUrl("https://example.com/docs", "/guide")).toBe("https://example.com/docs/guide");
    expect(docsPublicUrl("https://example.com/docs", "/")).toBe("https://example.com/docs");
    expect(docsPublicUrl("https://acme.doxa.page", "/")).toBe("https://acme.doxa.page/");
  });
});

describe("docs proxy hostname", () => {
  const id = "0b8f6f6e-3c59-4a2b-8b0e-0d6a4f2f9c11";

  test("uses the project slug", () => {
    const hostname = createDocsProxyHostname({ id, slug: "acme" }, "doxa.page");
    expect(hostname).toBe("acme--proxy.doxa.page");
    expect(isDocsProxyHostname(hostname, "doxa.page")).toBe(true);
  });

  test("uses the site ID when the slug does not fit one DNS label", () => {
    const hostname = createDocsProxyHostname({ id, slug: "a".repeat(80) }, "doxa.page");
    expect(hostname.split(".")[0]!.length).toBeLessThanOrEqual(63);
    expect(isDocsProxyHostname(hostname, "doxa.page")).toBe(true);
  });

  test.each([
    "acme.doxa.page",
    "acme--0123456789ab.doxa.page",
    "--proxy.doxa.page",
    "a.acme--proxy.doxa.page",
    "acme--proxy.example.com",
  ])("does not match %j", (hostname) => {
    expect(isDocsProxyHostname(hostname, "doxa.page")).toBe(false);
  });

  test("matches nothing without a docs base domain", () => {
    expect(isDocsProxyHostname("acme--proxy.doxa.page", undefined)).toBe(false);
  });
});
