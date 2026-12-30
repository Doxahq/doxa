import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";

import { parseRuntimeMdx } from "@doxahq/mdx-runtime";

import {
  createMermaid,
  createProseComponents,
  RuntimeMdxContent,
  Embed,
  createPre,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../src";

const Icon = ({ className }: { className?: string }) => <i className={className} />;
const Pre = createPre({ copy: Icon, copied: Icon });

describe("code fence", () => {
  test("shows the language before the copy control", () => {
    const html = renderToStaticMarkup(
      <Pre raw="const ready = true;" data-language="typescript">
        <code>const ready = true;</code>
      </Pre>,
    );
    expect(html).toContain('data-code-language="true"');
    expect(html.indexOf(">typescript</span>")).toBeLessThan(
      html.indexOf('aria-label="Copy to clipboard"'),
    );
    expect(html).toContain('<pre data-language="typescript"><code>');
  });

  test("leaves out the copy control without source text", () => {
    const html = renderToStaticMarkup(
      <Pre data-language="text">
        <code>visible code</code>
      </Pre>,
    );
    expect(html).not.toContain("Copy to clipboard");
  });
});

describe("tabs", () => {
  test("renders the active panel with its trigger", () => {
    const html = renderToStaticMarkup(
      <Tabs defaultValue="npm">
        <TabsList>
          <TabsTrigger value="npm">npm</TabsTrigger>
          <TabsTrigger value="pnpm">pnpm</TabsTrigger>
        </TabsList>
        <TabsContent value="npm">npm install</TabsContent>
        <TabsContent value="pnpm">pnpm add</TabsContent>
      </Tabs>,
    );
    expect(html).toContain('data-slot="tabs"');
    expect(html).toContain("npm install");
    expect(html).not.toContain("pnpm add");
  });
});

describe("diagram", () => {
  test("draws the host's SVG into the server HTML, with scoped ids", () => {
    const render = vi.fn((_text: string, options?: { idPrefix?: string }) => ({
      svg: `<svg aria-labelledby="${options?.idPrefix}title"><title id="${options?.idPrefix}title">Build</title><g id="A"><path marker-end="url(#A)"/></g><a href="#install">Install</a></svg>`,
    }));
    const Mermaid = createMermaid({ render });
    const html = renderToStaticMarkup(<Mermaid chart={"graph TD\nA-->B"} />);
    expect(render).toHaveBeenCalledTimes(1);
    const prefix = render.mock.calls[0][1]?.idPrefix ?? "";
    expect(prefix).toMatch(/^doxa-mermaid-[a-zA-Z0-9_-]+-$/);
    expect(html).toContain('data-state="rendered"');
    expect(html).toContain("doxa-mermaid not-prose");
    expect(html).toContain(`id="${prefix}A"`);
    expect(html).toContain(`url(#${prefix}A)`);
    expect(html).toContain(`aria-labelledby="${prefix}title"`);
    // A link to a page anchor keeps its target.
    expect(html).toContain('href="#install"');
  });

  test("shows the parse error in place of the diagram", () => {
    const Mermaid = createMermaid({
      render: () => {
        throw new Error("Parse error on line 2");
      },
    });
    const html = renderToStaticMarkup(<Mermaid chart={"flowchart LR\n  A -->"} />);
    expect(html).toContain('data-state="error"');
    expect(html).toContain("This diagram could not be drawn.");
    expect(html).toContain("Parse error on line 2");
  });
});

describe("accordion", () => {
  const render = (source: string) =>
    renderToStaticMarkup(
      <RuntimeMdxContent
        document={parseRuntimeMdx(source)}
        components={createProseComponents()}
      />,
    );

  test("keeps the closed content in the HTML", () => {
    const html = render(
      '<Accordion title="Can I export my data?">\n\nYes, as **CSV**.\n\n</Accordion>\n',
    );
    expect(html).toMatch(/^<details data-slot="accordion" class=/);
    expect(html).toContain("Can I export my data?</span></summary>");
    expect(html).toContain("<p>Yes, as <strong>CSV</strong>.</p>");
  });

  test("starts open with defaultOpen", () => {
    expect(render('<Accordion title="A" defaultOpen>\n\nText.\n\n</Accordion>\n')).toContain(' open=""');
    expect(render('<Accordion title="A" defaultOpen={false}>\n\nText.\n\n</Accordion>\n')).not.toContain(' open=""');
  });

  test("puts accordions in a row next to each other, so they join into one group", () => {
    const html = render(
      '<Accordion title="A">\n\nOne.\n\n</Accordion>\n\n<Accordion title="B">\n\nTwo.\n\n</Accordion>\n',
    );
    expect(html).toContain('</details><details data-slot="accordion"');
  });
});

describe("embed", () => {
  test("plays a supported video in a lazy iframe", () => {
    const html = renderToStaticMarkup(
      <Embed url="https://youtu.be/dQw4w9WgXcQ" title="Quick start" />,
    );
    expect(html).toContain(
      'src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"',
    );
    expect(html).toContain('title="Quick start"');
    expect(html).toContain('loading="lazy"');
  });

  test("renders any other address as a link, never an iframe", () => {
    const html = renderToStaticMarkup(<Embed url="https://example.com/video" />);
    expect(html).not.toContain("<iframe");
    expect(html).toContain('href="https://example.com/video"');
  });

  test("renders nothing for an address that is not http", () => {
    expect(renderToStaticMarkup(<Embed url="javascript:alert(1)" />)).toBe("");
  });
});

describe("landing page blocks", () => {
  const components = createProseComponents({ resolveImageUrl: (url) => `https://cdn.test${url}` });
  const render = (source: string) =>
    renderToStaticMarkup(<RuntimeMdxContent document={parseRuntimeMdx(source)} components={components} />);

  test("a Hero draws its title, its accent in the primary color and its description", () => {
    const html = render('<Hero title="Build with" accent="Acme" description="Memory for agents." />');
    expect(html).toMatch(/<h1 [^>]*>Build with <span class="text-primary">Acme<\/span><\/h1>/);
    expect(html).toContain(">Memory for agents.</p>");
  });

  test("a cover card draws both pictures, one for each color mode, and its description", () => {
    const html = render(
      '<Card title="Start" description="Five minutes." href="/start" image="/a/light.png" imageDark="/a/dark.png" variant="cover" />',
    );
    expect(html).toMatch(/<img src="https:\/\/cdn\.test\/a\/light\.png"[^>]*class="[^"]*aspect-\[2\/1\][^"]*dark:hidden"/);
    expect(html).toMatch(/<img src="https:\/\/cdn\.test\/a\/dark\.png"[^>]*class="[^"]*hidden dark:block"/);
    expect(html).toContain("Five minutes.");
  });

  test("an image card keeps one picture for both modes without imageDark, and no description", () => {
    const html = render('<Card title="Start" description="Five minutes." image="/a/light.png" variant="image" />');
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).not.toContain("dark:hidden");
    expect(html).not.toContain("Five minutes.");
  });

  // The article rule `.prose img { width: 100% }` has no layer, so it wins over
  // the size classes. A logo then fills the card and pushes the title out.
  test("the icon picture of a card is outside the prose image rule, so it keeps the icon size", () => {
    const html = render('<Card title="Camel AI" iconImage="/icons/camel.svg">Agents.</Card>');
    expect(html).toMatch(/<img src="https:\/\/cdn\.test\/icons\/camel\.svg"[^>]*class="not-prose [^"]*size-5\.5"/);
  });
});
