import { describe, expect, it } from "vitest";

import { findBasePath, imageAddress, repositoryLink } from "../src/site/mintlify/addresses";
import { readMintlifyPage } from "../src/site/mintlify/manifest";
import { coderoneSite, mintlifyHtml } from "./mintlify-site-support";

describe("readMintlifyPage", () => {
  it("reads the page, the navigation and the config of a real page", () => {
    const html = coderoneSite().get("https://coderone.mintlify.site/docs/essentials/code")!;
    const result = readMintlifyPage(html);
    if (!result.ok) throw new Error(result.reason);
    expect(result.page).toMatchObject({
      href: "/essentials/code",
      fileLocation: "essentials/code.mdx",
      pageType: "default",
      metadata: { title: "Code blocks", icon: "code" },
      basePaths: ["", "/docs"],
      docsConfig: { name: "Mint Starter Kit" },
    });
    expect(result.page.compiledSource).toContain("_createMdxContent");
    expect(Object.keys(result.page.nav)).toEqual(["global", "tabs"]);
  });

  it("reads the spec file and the operation of an API page, at the top or in the data", () => {
    const withReference = (reference: unknown) => `<template data-mint="manifest">${JSON.stringify({ page: { pageMetadata: { href: "/get" }, openApiReferenceData: reference } })}</template>`;
    const fileOf = (html: string) => {
      const result = readMintlifyPage(html);
      return result.ok ? result.page.openApi?.file : result.reason;
    };
    expect(fileOf(withReference({ operation: {}, originalFileLocation: "api-reference/openapi.json" }))).toBe("api-reference/openapi.json");
    expect(fileOf(withReference({ data: { originalFileLocation: "swagger.json" } }))).toBe("swagger.json");
    expect(fileOf(withReference({ originalFileLocation: { path: "openapi.json" } }))).toBeUndefined();
    expect(fileOf(withReference({ originalFileLocation: "  " }))).toBeUndefined();
    expect(fileOf(withReference("openapi.json"))).toBeUndefined();
    expect(fileOf(mintlifyHtml({ pageMetadata: { href: "/a" } }, { nav: {} }))).toBeUndefined();

    const split = readMintlifyPage(withReference({ originalFileLocation: "openapi.json", data: { operation: { description: " Lists users. " } } }));
    expect(split.ok ? split.page.openApi : split.reason).toEqual({ file: "openapi.json", description: "Lists users." });
  });

  it("says when a page has no manifest", () => {
    expect(readMintlifyPage("<html><template>{}</template></html>")).toEqual({ ok: false, reason: "not_mintlify" });
  });

  it("refuses broken or hostile JSON without throwing", () => {
    const hostile = [
      '<template data-mint="manifest">{"page": </template>',
      '<template data-mint="manifest">[1,2]</template>',
      '<template data-mint="manifest">{"page": {"pageMetadata": {"href": "no-slash"}}}</template>',
      '<template data-mint="manifest">{"page": {"pageMetadata": {"href": "/a"}}, "__proto__": {"polluted": true}}</template>',
    ];
    expect(hostile.map((html) => readMintlifyPage(html).ok)).toEqual([false, false, false, true]);
    expect(Object.prototype).not.toHaveProperty("polluted");
  });

  it("ignores fields of the wrong type", () => {
    const html = '<template data-mint="manifest">{"page": {"pageMetadata": {"href": "/a"}, "mdx": {"mdxSource": {"compiledSource": 5}}, "pageType": 3}, "nav": [1], "basePath": 7}</template>';
    const result = readMintlifyPage(html);
    if (!result.ok) throw new Error(result.reason);
    expect(result.page).toEqual({ metadata: { href: "/a" }, href: "/a", pageType: "default", nav: {}, basePaths: [], docsConfig: {} });
  });

  it("reads a bounded number of templates", () => {
    const page = mintlifyHtml({ pageMetadata: { href: "/a" } }, { nav: {} });
    expect(readMintlifyPage("<template data-x></template>".repeat(100) + page).ok).toBe(true);
    expect(readMintlifyPage("<template data-x></template>".repeat(500) + page).ok).toBe(false);
    expect(readMintlifyPage(`${"<template".repeat(200_000)}${"x".repeat(2_000_000)}${page}`).ok).toBe(false);
    expect(readMintlifyPage(`${"x".repeat(2_000_000)}${page}`).ok).toBe(true);
  });

  it("finds the manifest after an unclosed tag", () => {
    const page = mintlifyHtml({ pageMetadata: { href: "/a" } }, { nav: {} });
    expect(readMintlifyPage(`<template ${"a".repeat(1000)}${page}`).ok).toBe(true);
  });
});

describe("Mintlify addresses", () => {
  const location = { origin: "https://acme.com", basePath: "/docs" };

  it("finds the base path from the manifest, the config or the address", () => {
    expect(findBasePath(new URL("https://acme.com/docs/a/b"), "/a/b", ["", "/docs"])).toBe("/docs");
    expect(findBasePath(new URL("https://acme.com/docs"), "/intro", ["", "/docs"])).toBe("/docs");
    expect(findBasePath(new URL("https://acme.com/help/a"), "/a", ["", ""])).toBe("/help");
    expect(findBasePath(new URL("https://acme.com/a"), "/a", ["/docs"])).toBe("");
    expect(findBasePath(new URL("https://acme.com/x/y"), "/a", ["/../etc"])).toBe("");
  });

  it("turns links into the docs into root paths without the base path", () => {
    expect(repositoryLink("https://acme.com/docs/guide?x=1#y", location)).toBe("/guide?x=1#y");
    expect(repositoryLink("https://acme.com/docs", location)).toBe("/");
    expect(repositoryLink("/docs/guide#y", location)).toBe("/guide#y");
    expect(repositoryLink("/guide", location)).toBe("/guide");
    expect(repositoryLink("https://acme.com/blog", location)).toBe("https://acme.com/blog");
    expect(repositoryLink("https://other.com/docs/guide", location)).toBe("https://other.com/docs/guide");
    expect(repositoryLink("mailto:a@acme.com", location)).toBe("mailto:a@acme.com");
  });

  it("resolves image addresses, and keeps only web addresses", () => {
    const page = "https://acme.com/docs/guides/a";
    expect(imageAddress("/images/x.png", page, location)).toBe("https://acme.com/docs/images/x.png");
    expect(imageAddress("/docs/images/x.png", page, location)).toBe("https://acme.com/docs/images/x.png");
    expect(imageAddress("x.png", page, location)).toBe("https://acme.com/docs/guides/x.png");
    expect(imageAddress("//cdn.com/x.png", page, location)).toBe("https://cdn.com/x.png");
    expect(imageAddress("data:image/png;base64,AAA", page, location)).toBeNull();
    expect(imageAddress("javascript:alert(1)", page, location)).toBeNull();
    expect(imageAddress("https://user:pw@cdn.com/x.png", page, location)).toBeNull();
  });
});

describe("Cloudflare email obfuscation", () => {
  /** How Cloudflare codes an address: a key byte, then each byte of the address XOR the key. */
  const code = (address: string, key = 0x5a) => [key, ...new TextEncoder().encode(address)].map((byte, index) => (index === 0 ? byte : byte ^ key).toString(16).padStart(2, "0")).join("");

  it("restores the addresses that Cloudflare writes into the manifest JSON", () => {
    const element = `<a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="${code("help@acme.com")}">[email&#160;protected]</a>`;
    const page = mintlifyHtml({ pageMetadata: { href: "/a", title: "Mail" }, compiledSource: "x" }, { nav: {} })
      .replace('"title":"Mail"', `"title":"Write to ${element}","url":"/cdn-cgi/l/email-protection#${code("sales@acme.com")}"`);
    const result = readMintlifyPage(page);
    if (!result.ok) throw new Error(result.reason);
    expect(result.page.metadata).toMatchObject({ title: "Write to help@acme.com", url: "mailto:sales@acme.com" });
  });

  it("keeps an address hidden when it would break the JSON", () => {
    const element = `<a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="${code('a"b@c.d')}">x</a>`;
    const page = mintlifyHtml({ pageMetadata: { href: "/a", title: "T" } }, { nav: {} }).replace('"title":"T"', `"title":"${element}"`);
    const result = readMintlifyPage(page);
    expect(result.ok && result.page.metadata.title).toBe("[email protected]");
  });
});
