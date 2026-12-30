import { describe, expect, it } from "vitest";

import { convert, mintlifyConfig, pageAt } from "./support";

const CARD = (href: string, title: string, name: string) => `
    <a href="${href}" className="group flex flex-col overflow-hidden rounded-2xl border">
      <img className="block dark:hidden aspect-[2/1] w-full object-cover" src="/images/light/${name}.png" alt="${title} thumbnail" />
      <img className="hidden dark:block aspect-[2/1] w-full object-cover" src="/images/dark/${name}.png" alt="${title} thumbnail" />
      <div className="flex flex-col gap-2 px-4 pb-4 pt-3 text-left">
        <h3 className="text-base font-semibold">
          ${title}
        </h3>
        <p className="text-sm text-gray-600">
          About ${title}.
        </p>
      </div>
    </a>`;

const LANDING = `---
title: "Build AI apps"
mode: "custom"
---

<div className="px-4 pt-8 pb-6 max-w-4xl mx-auto text-center space-y-4">
  <h1 className="text-3xl font-bold">
    Build with <span className="text-primary">Acme</span>
  </h1>

  <p className="max-w-3xl mx-auto text-base">
    Acme keeps the memory of your agents.
  </p>
</div>

<section className="px-4 pt-4 pb-6 max-w-6xl mx-auto">
  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
${CARD("/quickstart", "Quickstart", "quickstart")}
${CARD("/guides/agents", "Agents", "agents")}
  </div>
</section>
`;

function site(files: Record<string, string>, images: string[] = []) {
  const pages = Object.keys(files).map((path) => path.replace(/\.mdx$/, ""));
  return convert(
    { "docs.json": mintlifyConfig({ pages }), ...files },
    { images: Object.fromEntries(images.map((path) => [path, 1])) },
  );
}

describe("HTML layouts of a Mintlify page", () => {
  it("makes a landing page of a custom page, with a Hero and a grid of cover cards", () => {
    const images = ["quickstart", "agents"].flatMap((name) => [`images/light/${name}.png`, `images/dark/${name}.png`]);
    const result = site({ "index.mdx": LANDING, "quickstart.mdx": "---\ntitle: Q\n---\n\nQ", "guides/agents.mdx": "---\ntitle: A\n---\n\nA" }, images);
    const content = pageAt(result, "/").content;

    expect(content).toContain("layout: landing\n");
    expect(content).toContain('<Hero title="Build with" accent="Acme" description="Acme keeps the memory of your agents." />');
    expect(content).toContain('<CardGrid columns="3">');
    expect(content).toMatch(
      /<Card title="Quickstart" description="About Quickstart\." href="\/quickstart" image="[^"]+" imageDark="[^"]+" variant="cover" \/>/,
    );
    expect(content).toMatch(/<Card title="Agents" [^>]*href="\/guides\/agents"[^>]*variant="cover" \/>/);
    // The two pictures of a card are two files, the light one first.
    const [light, dark] = [...content.matchAll(/image(?:Dark)?="([^"]+)"/g)].map(([, url]) => url);
    expect(light).not.toBe(dark);
    expect(result.report.missingImages.items).toEqual([]);
  });

  it("keeps a card with one picture, and a Hero without an accent", () => {
    const result = site(
      {
        "index.mdx": `<div className="text-center"><h1>Welcome</h1></div>

<div className="grid grid-cols-2">
  <a href="/a"><img src="/one.png" /><h3>One</h3></a>
  <div><img src="/two.png" /><h4>Two</h4><p>Second.</p></div>
</div>
`,
        "a.mdx": "A",
      },
      ["one.png", "two.png"],
    );
    const content = pageAt(result, "/").content;
    expect(content).toContain('<Hero title="Welcome" />');
    expect(content).toContain('<CardGrid columns="2">');
    expect(content).toMatch(/<Card title="One" href="\/a" image="[^"]+" variant="cover" \/>/);
    expect(content).toMatch(/<Card title="Two" description="Second\." image="[^"]+" variant="cover" \/>/);
  });

  it.each([
    ["a heading that is not centered", `<div><h1>Welcome</h1><p>Hi.</p></div>`],
    ["a centered block with more than a top", `<div className="text-center"><h1>Welcome</h1><ul><li>One</li></ul></div>`],
    ["a title with more markup than an accent", `<div className="text-center"><h1><strong>Big</strong> and <span>small</span></h1></div>`],
  ])("keeps the plain rules for %s", (_name, body) => {
    const content = pageAt(site({ "index.mdx": body }), "/").content;
    expect(content).not.toContain("<Hero");
  });

  it.each([
    ["an item that is not a card", `<div className="grid grid-cols-2"><a href="/a"><img src="/one.png" /><h3>One</h3></a><p>Text</p></div>`],
    ["a card with two headings", `<div className="grid"><div><img src="/one.png" /><h3>One</h3><h3>Two</h3></div></div>`],
    ["a card with a list", `<div className="grid"><div><img src="/one.png" /><h3>One</h3><ul><li>x</li></ul></div></div>`],
  ])("keeps a grid as it is for %s", (_name, body) => {
    const content = pageAt(site({ "index.mdx": body, "a.mdx": "A" }, ["one.png"]), "/").content;
    expect(content).not.toContain("<CardGrid");
  });

  it.each([
    ["custom", "layout: landing\n"],
    ["wide", "layout: wide\n"],
    ["center", "layout: wide\n"],
    ["default", undefined],
  ])("gives a page with mode %s its Doxa layout", (mode, line) => {
    const content = pageAt(site({ "index.mdx": `---\ntitle: T\nmode: ${mode}\n---\n\nText` }), "/").content;
    if (line) expect(content).toContain(line);
    else expect(content).not.toContain("layout:");
  });
});
