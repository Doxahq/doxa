import { describe, expect, it } from "vitest";

import { parseCompiledMdx } from "../src/site/mintlify/compiled-mdx";
import type { CompiledElement } from "../src/site/mintlify/compiled-tree";
import { writeMintlifyMdx } from "../src/site/mintlify/mdx-writer";
import { svgFromJsx } from "../src/svg-icon";
import { bodyOf, mintlifyPage } from "./support";

/** A compiled page whose content is `body`, with the bindings that Mintlify writes. */
function compiled(body: string): string {
  return [
    '"use strict";const{Fragment:_Fragment,jsx:_jsx,jsxs:_jsxs}=arguments[0];const{useMDXComponents:_provideComponents}=arguments[0];',
    "function _createMdxContent(props){const _components={a:`a`,p:`p`,..._provideComponents(),...props.components},{Card}=_components;",
    `return ${body}}`,
    "function MDXContent(props={}){return _createMdxContent(props)}return{default:MDXContent};",
  ].join("");
}

function card(source: string): CompiledElement {
  const result = parseCompiledMdx(compiled(source));
  if (!result.ok) throw new Error(result.reason);
  const [node] = result.nodes;
  if (node?.type !== "element") throw new Error("no element");
  return node;
}

const context = { image: (address: string) => `IMG:${address}`, link: (address: string) => address };

const DRAWN_CARD = `<Card
    title="Ops"
    icon={
      <svg xmlns="http://www.w3.org/2000/svg" width="25" height={26} viewBox="0 0 30 36" fill="none" className="logo">
        <path strokeWidth={2} fillRule="evenodd" d="M10 6
          L20 6Z" fill="#8F74E0" onClick="alert(1)" style={{ color: "red" }}></path>
        <script>alert(1)</script>
      </svg>
    }
    href="/ops"
  >
    Watch the agents.
  </Card>`;

describe("an <svg> drawing as a card icon", () => {
  it("becomes an SVG file: SVG names, one-line values, and no code", () => {
    const svg = svgFromJsx(`<svg viewBox="0 0 24 24"><path strokeWidth={2} strokeLinecap="round" xlinkHref="#a" d="M0
      0h24" onClick="x()" /><script>alert(1)</script><text>{"A & B"}</text></svg>`);
    expect(svg).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path stroke-width="2" stroke-linecap="round" xlink:href="#a" d="M0 0h24"/><text>A &amp; B</text></svg>',
    );
  });

  it("is no file when the code is not one <svg> element, or holds other code", () => {
    expect(svgFromJsx("<div />")).toBeNull();
    expect(svgFromJsx("<svg {...props} />")).toBeNull();
    expect(svgFromJsx("<svg><path d={shape} /></svg>")).toBe('<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>');
    expect(svgFromJsx(`<svg>${"<path d=\"M0 0\" />".repeat(5000)}</svg>`)).toBeNull();
  });

  it("is copied as the icon picture of a card in a repository page, once for each drawing", () => {
    const site = mintlifyPage(`<CardGroup cols={2}>\n  ${DRAWN_CARD}\n  ${DRAWN_CARD.replace('"Ops"', '"Ops 2"')}\n</CardGroup>\n`);
    const body = bodyOf(site, "/guide");
    expect(body.match(/iconImage="\/__doxa-import-image\/0"/g)).toHaveLength(2);
    expect(site.images).toHaveLength(1);
    expect(site.images[0]!.sourcePath).toBe("doxa-drawings/icon-1.svg");
    expect(site.images[0]!.content).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="25" height="26" viewBox="0 0 30 36" fill="none" class="logo"><path stroke-width="2" fill-rule="evenodd" d="M10 6 L20 6Z" fill="#8F74E0"/></svg>',
    );
  });

  it("keeps an icon name a Doxa icon, and an icon address a copied picture", () => {
    const site = mintlifyPage('<Card title="A" icon="rocket" />\n\n<Card title="B" icon="/logos/b.svg" />\n', { "logos/b.svg": "" }, { "logos/b.svg": 10 });
    const body = bodyOf(site, "/guide");
    expect(body).toContain('<Card title="A" icon="rocket" />');
    expect(body).toContain('<Card title="B" iconImage="/__doxa-import-image/0" />');
  });
});

describe("a card icon on a live Mintlify site", () => {
  it("reads an <svg> drawing in a prop as the drawing, and any other element as code", () => {
    const drawn = card('_jsx(Card,{title:"Ops",icon:_jsxs("svg",{viewBox:"0 0 30 36",children:[_jsx("path",{strokeWidth:2,d:"M0 0"})]})})');
    expect(drawn.props[1]).toMatchObject({ key: "icon", value: { kind: "svg", element: { name: "svg", kind: "html" } } });
    const other = card('_jsx(Card,{title:"Ops",icon:_jsx("div",{})})');
    expect(other.props[1]).toMatchObject({ key: "icon", value: { kind: "unsupported" } });
  });

  it("writes the drawing as JSX, copies an icon picture and keeps an icon name", () => {
    const { body } = writeMintlifyMdx(
      [
        card('_jsx(Card,{title:"Ops",icon:_jsxs("svg",{viewBox:"0 0 30 36",children:[_jsx("path",{strokeWidth:2,d:"M0\\n 0"})]})})'),
        card('_jsx(Card,{title:"Camel",icon:"https://cdn.acme.com/camel.svg"})'),
        card('_jsx(Card,{title:"Go",icon:"rocket"})'),
      ],
      context,
    );
    expect(body).toBe(
      [
        '<Card title="Ops" icon={<svg viewBox="0 0 30 36"><path strokeWidth={2} d="M0 0" /></svg>} />',
        '<Card title="Camel" icon="IMG:https://cdn.acme.com/camel.svg" />',
        '<Card title="Go" icon="rocket" />',
      ].join("\n\n"),
    );
  });
});
