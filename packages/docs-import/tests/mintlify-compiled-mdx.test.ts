import { describe, expect, it } from "vitest";

import { parseCompiledMdx } from "../src/site/mintlify/compiled-mdx";
import type { CompiledElement, CompiledNode } from "../src/site/mintlify/compiled-tree";
import { readFixture } from "./mintlify-site-support";

/** A compiled page whose content is `body`, with the bindings that Mintlify writes. */
function compiled(body: string, components = "Card,CodeBlock,Heading,Tree"): string {
  return [
    '"use strict";const{Fragment:_Fragment,jsx:_jsx,jsxs:_jsxs}=arguments[0];const{useMDXComponents:_provideComponents}=arguments[0];',
    `function _createMdxContent(props){const _components={a:\`a\`,p:\`p\`,..._provideComponents(),...props.components},{${components}}=_components;`,
    `return ${body}}`,
    "function MDXContent(props={}){return _createMdxContent(props)}return{default:MDXContent};",
  ].join("");
}

function nodes(source: string): CompiledNode[] {
  const result = parseCompiledMdx(source);
  if (!result.ok) throw new Error(result.reason);
  return result.nodes;
}

function first(source: string): CompiledElement {
  const [node] = nodes(source);
  if (node?.type !== "element") throw new Error("no element");
  return node;
}

describe("parseCompiledMdx", () => {
  it("reads the tree of a real page", () => {
    const tree = nodes(readFixture("compiled/quickstart.js"));
    const elements = tree.filter((node): node is CompiledElement => node.type === "element");
    expect(elements.slice(0, 3).map(({ kind, name }) => `${kind}:${name}`)).toEqual(["component:Heading", "markdown:p", "component:Card"]);
    expect(elements[2]!.props).toEqual([
      { key: "title", value: { kind: "string", value: "Updating this page" } },
      { key: "color", value: { kind: "string", value: "#10B981" } },
      { key: "icon", value: { kind: "string", value: "battery-charging" } },
    ]);
    const cards = elements.find((element) => element.name === "CardGroup")!;
    expect(cards.props).toEqual([{ key: "cols", value: { kind: "number", value: 2 } }]);
  });

  it("reads literal props: strings, templates, numbers, booleans, null, arrays and objects", () => {
    const element = first(compiled('_jsx(Card,{a:"x",b:`y`,c:2,d:-1.5,e:true,f:null,g:[1,"two",[false]],h:{"data-x":`1`,y:{z:0}},"data-og":`3`})'));
    expect(element.props).toEqual([
      { key: "a", value: { kind: "string", value: "x" } },
      { key: "b", value: { kind: "string", value: "y" } },
      { key: "c", value: { kind: "number", value: 2 } },
      { key: "d", value: { kind: "number", value: -1.5 } },
      { key: "e", value: { kind: "boolean", value: true } },
      { key: "f", value: { kind: "null" } },
      { key: "g", value: { kind: "array", items: [{ kind: "number", value: 1 }, { kind: "string", value: "two" }, { kind: "array", items: [{ kind: "boolean", value: false }] }] } },
      { key: "h", value: { kind: "object", entries: [{ key: "data-x", value: { kind: "string", value: "1" } }, { key: "y", value: { kind: "object", entries: [{ key: "z", value: { kind: "number", value: 0 } }] } }] } },
      { key: "data-og", value: { kind: "string", value: "3" } },
    ]);
  });

  it("marks code in props as unsupported and never runs it", () => {
    const element = first(compiled("_jsx(Card,{a:`x${globalThis.y}`,b:props.count,c:()=>1,d:[1,x],e:{...rest},f:/re/,g:_jsx(Icon,{}),...other})"));
    expect(element.props.map(({ key, value }) => [key, value.kind])).toEqual([
      ["a", "unsupported"], ["b", "unsupported"], ["c", "unsupported"], ["d", "unsupported"], ["e", "unsupported"], ["f", "unsupported"], ["g", "unsupported"], ["...", "unsupported"],
    ]);
    expect(element.props[1]!.value).toEqual({ kind: "unsupported", source: "props.count" });
  });

  it("reads constants of the page whose values are literals, and reports the others", () => {
    const source = compiled("_jsxs(Steps,{children:[_jsx(Step,{title:strings.key,html:{__html:strings.list[1]},n:count,label:strings.label(`x`)}),strings.intro,fmt(`fmt`),strings.label(globalThis.x),strings.run(`x`),later,dynamic.x,strings.missing]})", "Step,Steps").replace(
      "function _createMdxContent",
      'const strings={key:`Generate a key`,label:name=>`Use ${name}`,run:name=>run(name),intro:"Hello",list:[`a`,`b`]};const fmt=(tool)=>`Run ${tool} now`;const count=-2;const dynamic=load();let later=`x`;function _createMdxContent',
    );
    const [steps] = nodes(source);
    if (steps?.type !== "element") throw new Error("no element");
    const step = steps.children[0];
    if (step?.type !== "element") throw new Error("no step");
    expect(step.props).toEqual([
      { key: "title", value: { kind: "string", value: "Generate a key" } },
      { key: "html", value: { kind: "object", entries: [{ key: "__html", value: { kind: "string", value: "b" } }] } },
      { key: "n", value: { kind: "number", value: -2 } },
      { key: "label", value: { kind: "string", value: "Use x" } },
    ]);
    expect(steps.children.slice(1)).toEqual([
      { type: "text", value: "Hello" },
      { type: "text", value: "Run fmt now" },
      { type: "unsupported", source: "strings.label(globalThis.x)" },
      { type: "unsupported", source: "strings.run(`x`)" },
      { type: "unsupported", source: "later" },
      { type: "unsupported", source: "dynamic.x" },
      { type: "unsupported", source: "strings.missing" },
    ]);
  });

  it("keeps a key such as __proto__ as data", () => {
    const element = first(compiled('_jsx(Card,{style:{"__proto__":{polluted:true}}})'));
    expect(element.props[0]!.value).toEqual({ kind: "object", entries: [{ key: "__proto__", value: { kind: "object", entries: [{ key: "polluted", value: { kind: "boolean", value: true } }] } }] });
    expect(Object.prototype).not.toHaveProperty("polluted");
  });

  it("names components, Markdown elements, HTML tags and nested components", () => {
    const tree = nodes(compiled("_jsxs(_Fragment,{children:[_jsx(Card,{}),_jsx(_components.p,{}),_jsx(`br`,{}),_jsx(\"sup\",{}),_jsx(Tree.Folder,{}),_jsx(_components[\"my-tag\"],{})]})"));
    expect(tree.map((node) => (node.type === "element" ? `${node.kind}:${node.name}` : node.type))).toEqual([
      "component:Card", "markdown:p", "html:br", "html:sup", "component:Tree.Folder", "markdown:my-tag",
    ]);
  });

  it("marks children that are code, and components that the page defines itself", () => {
    const tree = nodes(compiled("_jsxs(_Fragment,{children:[`a`,props.name,_jsx(LocalThing,{}),cond?`x`:`y`,null,false,3]})"));
    expect(tree).toEqual([
      { type: "text", value: "a" },
      { type: "unsupported", source: "props.name" },
      { type: "unsupported", source: "_jsx(LocalThing,{})" },
      { type: "unsupported", source: "cond?`x`:`y`" },
      { type: "text", value: "3" },
    ]);
  });

  it("reads the lines of a code block", () => {
    const block = nodes(readFixture("compiled/essentials_code.js")).find((node): node is CompiledElement => node.type === "element" && node.name === "CodeBlock")!;
    expect(block.props.map(({ key }) => key)).toEqual(["numberOfLines", "language"]);
    expect(block.children[0]).toMatchObject({ kind: "markdown", name: "pre" });
  });

  it("stops at the depth limit and the node limit", () => {
    const deep = (depth: number) => compiled(`${"_jsx(Card,{children:".repeat(depth)}\`x\`${"})".repeat(depth)}`);
    expect(parseCompiledMdx(deep(50)).ok).toBe(true);
    expect(parseCompiledMdx(deep(300))).toEqual({ ok: false, reason: "too_deep" });
    const wide = compiled(`_jsxs(_Fragment,{children:[${Array.from({ length: 50 }, () => "`x`").join(",")}]})`);
    expect(parseCompiledMdx(wide, { maxSourceLength: 1_000_000, maxNodes: 20, maxDepth: 10 })).toEqual({ ok: false, reason: "too_large" });
    expect(parseCompiledMdx("x".repeat(100), { maxSourceLength: 10, maxNodes: 10, maxDepth: 10 })).toEqual({ ok: false, reason: "too_large" });
  });

  it("refuses code that is not compiled MDX", () => {
    expect(parseCompiledMdx("this is not javascript (")).toEqual({ ok: false, reason: "unreadable" });
    expect(parseCompiledMdx("function other(){return 1}")).toEqual({ ok: false, reason: "unreadable" });
    expect(parseCompiledMdx(`${"[".repeat(100_000)}${"]".repeat(100_000)}`).ok).toBe(false);
  });
});
