import { describe, expect, it } from "vitest";

import { comparePages } from "../src/compare";
import { pageUrl, type SiteAddress } from "../src/compare/site-address";

const SITE: SiteAddress = { origin: "https://acme.com", basePath: "/docs" };

/** A GitBook page: the header, the content, and then what GitBook adds below it. */
function gitbook(content: string, title = "Start"): string {
  return `<html><head><title>Acme</title></head><body><nav><a href="/docs/other">Other</a></nav>
    <main id="gitbook-main-content"><div>
      <header><nav><a href="/docs">Guides</a></nav><h1>${title}</h1></header>
      <div>${content}</div>
      <div><a href="/docs/next">Next page</a></div><p>Last updated 3 days ago</p><p>Was this helpful?</p>
    </div></main></body></html>`;
}

function mintlify(content: string, hidden = ""): string {
  return `<html><body><main><div data-layout-item="content">
    <div data-layout-item="eyebrow">Guides</div><h1>Start</h1>${content}
    <div data-layout-item="feedback">Was this page helpful?</div></div></main>${hidden}</body></html>`;
}

function compare(html: string, body: string, options: { frontmatter?: string; redirects?: Record<string, string>; liveUrl?: string } = {}) {
  const [differences] = comparePages({
    site: SITE,
    redirects: options.redirects ?? {},
    pages: [{ liveUrl: options.liveUrl ?? "https://acme.com/docs/start", html, source: `---\ntitle: Start\n${options.frontmatter ?? ""}---\n\n${body}` }],
  });
  return differences?.map(({ kind, side, detail }) => `${kind}:${side} ${detail}`) ?? null;
}

describe("comparePages", () => {
  it("finds no difference between two designs of the same page", () => {
    const html = gitbook(`
      <h2 id="one"><a href="#one"><svg></svg></a>One</h2>
      <p>Read “the <b>guide</b>” and <a href="/docs/other">the other page</a>.</p>
      <ul><li><p>First</p></li><li><p>Second</p></li></ul>
      <pre><button>Copy</button><code><span>npm</span> install<br></code></pre>
      <img src="https://acme.com/docs/~gitbook/image?url=https%3A%2F%2Fx.gitbook.io%2Ffiles%2FSet%2520Up.png%3Falt%3Dmedia&width=768">
      <table><thead><tr><th>Name</th><th>Use</th></tr></thead><tbody><tr><td>a</td><td><code>b</code></td></tr></tbody></table>`);
    const body = [
      "## One", 'Read "the **guide**" and [the other page](/other).', "- First\n- Second", "```bash\nnpm install\n```", "![](/assets/set-up-0a1b2c3d.png)",
      "| Name | Use |\n| --- | --- |\n| a | `b` |",
    ].join("\n\n");
    expect(compare(html, body)).toEqual([]);
  });

  it("names what only one of the two pages has", () => {
    const html = gitbook(`<h2>Set up</h2><p>Same text.</p><p>Only on the live page.</p><pre><code>a --live</code></pre>
      <p><a href="https://live.example.com/x">Live link</a></p><img src="/docs/files/live.png"><iframe src="https://www.youtube.com/embed/abc"></iframe>`);
    const body = "## Install\n\nSame text.\n\nOnly in Doxa.\n\n```\na --doxa\n```\n\n[Doxa link](https://doxa.example.com)\n\n![](/assets/doxa-0a1b2c3d.png)";
    expect(compare(html, body)).toEqual([
      "heading:live Set up",
      "text:live Only on the live page.",
      "text:live Live link",
      "code:live a --live",
      "link:live Live link (live.example.com/x)",
      "image:live live.png",
      "media:live https://www.youtube.com/embed/abc",
      "heading:doxa Install",
      "text:doxa Only in Doxa.",
      "text:doxa Doxa link",
      "code:doxa a --doxa",
      "link:doxa Doxa link (doxa.example.com)",
      "image:doxa doxa-0a1b2c3d.png",
    ]);
  });

  it("finds a changed order", () => {
    expect(compare(gitbook("<h2>One</h2><h2>Two</h2><h2>Three</h2>"), "## One\n\n## Three\n\n## Two")).toEqual(["order:both Two"]);
  });

  it("finds one changed word in the title", () => {
    expect(compare(gitbook("<p>Text</p>", "Start here"), "Text")).toEqual(["heading:live Start here"]);
  });

  it("follows the redirects of the new site, and knows a page by both addresses", () => {
    const html = gitbook('<p><a href="/docs/old">A</a> <a href="https://acme.com/docs/">B</a> <a href="other#part">C</a> <a href="#here">D</a></p>');
    expect(compare(html, "[A](/new) [B](/) [C](/other#a-part) [D](#there)", { redirects: { "/old": "/new" } })).toEqual([]);
    expect(compare(html, "[A](/new) [B](/) [C](/other#a-part) [D](#there)")).toEqual(["link:live A (/old)", "link:doxa A (/new)"]);
  });

  it("reads an email address that Cloudflare hides", () => {
    // The first byte is the key: "a@b.co".
    const hidden = `01${[..."a@b.co"].map((letter) => (letter.charCodeAt(0) ^ 1).toString(16).padStart(2, "0")).join("")}`;
    const html = gitbook(`<p>Write to <a href="/cdn-cgi/l/email-protection#x"><span data-cfemail="${hidden}">[email&#160;protected]</span></a>.</p>`);
    expect(compare(html, "Write to [a@b.co](mailto:a@b.co).")?.filter((line) => !line.startsWith("link:doxa"))).toEqual([]);
  });

  it("finds the content of a closed Mintlify tab in the data of the page", () => {
    const tabs = `<Tabs defaultValue="npm">
  <TabsList>
    <TabsTrigger value="npm">npm</TabsTrigger>
    <TabsTrigger value="pnpm">pnpm</TabsTrigger>
  </TabsList>

  <TabsContent value="npm">
    Use npm.
  </TabsContent>

  <TabsContent value="pnpm">
    Use pnpm now.

    \`\`\`js
    add("<id>", 1)
    \`\`\`
  </TabsContent>
</Tabs>`;
    const html = (data: string) => mintlify(`<div><button role="tab">npm</button><button role="tab">pnpm</button><div role="tabpanel"><p>Use npm.</p></div></div>`, data);
    const jsx = String.raw`_jsx(p,{children:\u0060Use pnpm now.\u0060}),_jsxs(span,{children:[_jsx(span,{children:\u0060add(\u0060}),_jsx(span,{children:\u0060\\\"\u003cid>\\\"\u0060}),_jsx(span,{children:\u0060, 1)\u0060})]})`;
    expect(compare(html(`<template data-mint="manifest">${jsx}</template>`), tabs)).toEqual([]);
    expect(compare(html(`<script>push("<p>Use pnpm now.</p><span>add(</span><span>\\"&#x3C;id>\\"</span><span>, 1)</span>")</script>`), tabs)).toEqual([]);
    expect(compare(html(""), tabs)).toEqual(["text:doxa Use pnpm now.", 'code:doxa add("<id>", 1)']);
  });

  it("does not report the words that a docs tool adds", () => {
    const html = mintlify(`<div data-callout-type="note"><p>Note</p><p>Careful.</p></div><div><div>1</div><p>First step</p></div>
      <a href="https://github.com/acme/docs/edit/main/start.mdx">Suggest edits</a>
      <a href="/docs/other"><img data-component-item="icon" src="/docs/icons/box.svg"><h2>Other</h2></a>`);
    const body = '<Note>\nCareful.\n</Note>\n\nFirst step\n\n<Card title="Other" href="/other" iconImage="/assets/box-0a1b2c3d.svg" />';
    expect(compare(html, body)).toEqual([]);
  });

  it("does not report the word that Mintlify writes before the title of an Expandable", () => {
    const html = mintlify(`<details><summary aria-expanded="false" data-component-part="expandable-button"><svg></svg><div><p>Show<!-- --> <!-- -->Navigation</p></div></summary>
      <div data-component-part="expandable-content"><p>The groups of the menu.</p></div></details>`);
    expect(compare(html, '<Accordion title="Navigation">\n  The groups of the menu.\n</Accordion>')).toEqual([]);
  });

  it("does not report the playground of an endpoint page", () => {
    const html = mintlify("<p>Makes a user.</p><p>Try it</p><pre>curl --request POST</pre>");
    expect(compare(html, '<ApiEndpoint method="POST" path="/users" />\n\nMakes a user.')?.filter((line) => line.includes(":live"))).toEqual([]);
  });

  it("answers null for a page that it does not know", () => {
    expect(compare("<html><body><main><h1>Start</h1></main></body></html>", "Text")).toBeNull();
    expect(compare("", "Text")).toBeNull();
  });

  it("answers null for a page that no parser can read, and goes on", () => {
    const pages = [
      { liveUrl: "https://acme.com/docs/a", html: gitbook(`${"<b>".repeat(100_000)}x`), source: "---\ntitle: Start\n---\n\nx" },
      { liveUrl: "https://acme.com/docs/b", html: gitbook("<p>x</p>"), source: "---\ntitle: Start\n---\n\nx" },
    ];
    expect(comparePages({ site: SITE, redirects: {}, pages })).toEqual([null, []]);
  });

  it("shortens a long text", () => {
    const [line] = compare(gitbook(`<p>${"long ".repeat(200)}</p>`), "") ?? [];
    expect(line?.length).toBeLessThan(220);
    expect(line).toMatch(/…$/);
  });
});

describe("pageUrl", () => {
  it("puts the path of the page after the path of the docs", () => {
    expect(pageUrl(SITE, "/")).toBe("https://acme.com/docs");
    expect(pageUrl(SITE, "/a b/ü")).toBe("https://acme.com/docs/a%20b/%C3%BC");
    expect(pageUrl({ origin: "https://docs.acme.com", basePath: "" }, "/")).toBe("https://docs.acme.com/");
  });
});
