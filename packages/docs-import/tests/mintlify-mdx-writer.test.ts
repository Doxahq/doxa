import { describe, expect, it } from "vitest";

import { parseCompiledMdx } from "../src/site/mintlify/compiled-mdx";
import type { CompiledElement, CompiledElementKind, CompiledNode, CompiledValue } from "../src/site/mintlify/compiled-tree";
import { writeMintlifyMdx, type MdxWriterContext } from "../src/site/mintlify/mdx-writer";
import { readFixture } from "./mintlify-site-support";

type Props = Record<string, string | number | boolean | CompiledValue>;

function el(kind: CompiledElementKind, name: string, props: Props = {}, ...children: (CompiledNode | string)[]): CompiledElement {
  return {
    type: "element",
    kind,
    name,
    props: Object.entries(props).map(([key, value]) => ({
      key,
      value: typeof value === "string" ? { kind: "string", value } : typeof value === "number" ? { kind: "number", value } : typeof value === "boolean" ? { kind: "boolean", value } : value,
    })),
    children: children.map((child) => (typeof child === "string" ? { type: "text", value: child } : child)),
  };
}

const md = (name: string, props: Props = {}, ...children: (CompiledNode | string)[]) => el("markdown", name, props, ...children);
const c = (name: string, props: Props = {}, ...children: (CompiledNode | string)[]) => el("component", name, props, ...children);
const html = (name: string, props: Props = {}, ...children: (CompiledNode | string)[]) => el("html", name, props, ...children);

const context: MdxWriterContext = { image: (address) => `IMG:${address}`, link: (address) => address.replace("https://acme.com/docs", "") };

function write(...nodes: (CompiledNode | string)[]) {
  return writeMintlifyMdx(nodes.map((node): CompiledNode => (typeof node === "string" ? { type: "text", value: node } : node)), context);
}

/** A code block as Mintlify compiles it: `pre` > `code` > one `span.line` for each line, with "\n" texts between. */
function codeBlock(props: Props, lines: string[]): CompiledElement {
  const spans = lines.flatMap((line, index) => [md("span", { className: "line" }, ...(line ? [md("span", { style: { kind: "object", entries: [] } }, line)] : [])), ...(index < lines.length - 1 ? ["\n"] : [])]);
  return c("CodeBlock", { numberOfLines: String(lines.length), ...props }, md("pre", { className: "shiki" }, md("code", { language: String(props.language ?? "text") }, ...spans)));
}

describe("writeMintlifyMdx", () => {
  it("writes headings, paragraphs and inline Markdown", () => {
    const { body, issues } = write(
      c("Heading", { level: "2", id: "get-started" }, "Get started"),
      "\n",
      md("p", {}, "A ", md("strong", {}, "bold"), ", ", md("em", {}, "em"), ", ", md("del", {}, "gone"), ", ", md("code", {}, "x()"), " and ", md("a", { href: "https://acme.com/docs/b", title: "T" }, "a link"), "."),
      md("hr"),
      md("p", {}, "line", md("br"), "next"),
    );
    expect(body).toBe("## Get started\n\nA **bold**, _em_, ~~gone~~, `x()` and [a link](/b \"T\").\n\n---\n\nline\\\nnext");
    expect(issues).toEqual([]);
  });

  it("escapes text that would read as Markdown or MDX", () => {
    const { body } = write(md("p", {}, "a <b> {c} *d* [e] # f"), md("p", {}, "import x from 'y'"));
    expect(body).toBe("a \\<b> \\{c} \\*d\\* \\[e] # f\n\n&#105;mport x from 'y'");
  });

  it("writes lists, task lists, quotes and tables with alignment", () => {
    const { body } = write(
      md("ol", { start: 3 }, "\n", md("li", {}, "one"), "\n", md("li", {}, "two ", md("code", {}, "2")), "\n"),
      md("ul", {}, md("li", {}, md("input", { type: "checkbox", checked: true, disabled: true }), " done")),
      md("blockquote", {}, "\n", md("p", {}, "Quoted"), "\n"),
      c("Table", {}, md("thead", {}, md("tr", {}, md("th", {}, "A"), md("th", { style: { kind: "object", entries: [{ key: "textAlign", value: { kind: "string", value: "center" } }] } }, "B"))), md("tbody", {}, md("tr", {}, md("td", {}, "1"), md("td", {}, md("strong", {}, "2"))))),
    );
    expect(body).toBe("3. one\n4. two `2`\n\n- [x] done\n\n> Quoted\n\n| A | B |\n| - | :-: |\n| 1 | **2** |");
  });

  it("writes a code block with its language and file name, without the last empty line", () => {
    const { body } = write(codeBlock({ language: "java", filename: "Hello.java", wrap: "true" }, ["class A {", "}", ""]), codeBlock({ language: "text" }, ["plain ```"]));
    expect(body).toBe("```java Hello.java wrap\nclass A {\n}\n```\n\n````\nplain ```\n````");
  });

  it("names shell code as bash", () => {
    expect(write(codeBlock({ language: "shellscript", filename: "" }, ["npm i"])).body).toBe("```bash\nnpm i\n```");
  });

  it("writes components with their props, as flow or on one line", () => {
    const { body } = write(
      c("CardGroup", { cols: 2 }, c("Card", { title: "A", icon: "rocket", href: "https://acme.com/docs/a", horizontal: true }, md("p", {}, "Text"))),
      c("Tip", {}, "Short tip"),
      c("Accordion", { title: "Set it up", id: "set-it-up" }, md("p", {}, "Body")),
      c("Accordion", { title: "Own id", id: "custom" }),
      md("p", {}, "Press ", c("Icon", { icon: "check", size: 12 }), " now"),
    );
    expect(body).toBe(
      [
        '<CardGroup cols={2}>\n  <Card title="A" icon="rocket" href="/a" horizontal>\n    Text\n  </Card>\n</CardGroup>',
        "<Tip>Short tip</Tip>",
        '<Accordion title="Set it up">\n  Body\n</Accordion>',
        '<Accordion title="Own id" id="custom" />',
        'Press <Icon icon="check" size={12} /> now',
      ].join("\n\n"),
    );
  });

  it("writes images: Markdown for a plain image, the HTML tag for one with more props", () => {
    const og = { "data-og-width": "800", width: "800", "data-og-height": "600", height: "600", "data-path": "images/a.png", "data-optimize": "true", "data-opv": "3", srcset: "a 280w" };
    const { body } = write(
      c("Frame", {}, c("OptimizedImage", { src: "https://cdn.com/a.png", alt: "A", ...og })),
      c("OptimizedImage", { src: "/b.png", style: { kind: "object", entries: [{ key: "borderRadius", value: { kind: "string", value: "0.5rem" } }] }, ...og, width: "300" }),
      c("Card", { title: "C", img: "/c.png" }),
      c("OptimizedFrame", { src: "https://www.youtube.com/embed/x", allowFullScreen: true }),
      html("br"),
    );
    expect(body).toBe(
      [
        "<Frame>\n  ![A](IMG:https://cdn.com/a.png)\n</Frame>",
        '<img src="IMG:/b.png" style={{ borderRadius: "0.5rem" }} width="300" />',
        '<Card title="C" img="IMG:/c.png" />',
        '<iframe src="https://www.youtube.com/embed/x" allowFullScreen />',
        "<br />",
      ].join("\n\n"),
    );
  });

  it("keeps a line break of a prop exact", () => {
    expect(write(html("button", { "data-prompt": 'a\n"b"' }, "Copy")).body).toBe('<button data-prompt={"a\\n\\"b\\""}>Copy</button>');
  });

  it("writes a link around blocks as the HTML tag", () => {
    expect(write(md("a", { href: "/q" }, html("div", { className: "tile" }, "Quick"))).body).toBe('<a href="/q"><div className="tile">Quick</div></a>');
  });

  it("writes the classes without the prefix that Mintlify adds when it builds the site", () => {
    const image = html("img", { src: "/light.png", alt: "Plan", className: "mint-block dark:mint-hidden -mint-mt-2 !mint-w-full mint-card-x text-primary" });
    expect(write(image).body).toBe('<img src="IMG:/light.png" alt="Plan" className="block dark:hidden -mt-2 !w-full card-x text-primary" />');
  });

  it("reports code that it leaves out", () => {
    const { body, issues } = write(c("Card", { title: "A", icon: { kind: "unsupported", source: "_jsx(Logo,{})" } }), { type: "unsupported", source: "props.x" });
    expect(body).toBe('<Card title="A" />');
    expect(issues).toEqual([
      { detail: "<Card> icon=_jsx(Logo,{})", message: expect.stringContaining("left out") },
      { detail: "props.x", message: expect.stringContaining("left out") },
    ]);
  });

  it("reports a heading anchor that the author chose", () => {
    const { issues } = write(c("Heading", { level: "2", id: "own" }, "Title"), c("Heading", { level: "3", id: "need-help%3F" }, "Need help?"), c("Heading", { level: "3", id: "title-1" }, "Title"));
    expect(issues.map(({ detail }) => detail)).toEqual(["#own"]);
  });

  it("writes a real page as its source", () => {
    const result = parseCompiledMdx(readFixture("compiled/navigation.js"));
    if (!result.ok) throw new Error(result.reason);
    const { body, issues } = writeMintlifyMdx(result.nodes, context);
    expect(issues).toEqual([]);
    expect(body).toContain('<CodeGroup>\n  ```json Regular Navigation\n  "navigation": {');
    expect(body).toContain("  ```json Nested Navigation\n  ```\n</CodeGroup>");
    expect(body).toContain("<Warning>\n  You cannot use `api` for the name of a folder");
  });
});
