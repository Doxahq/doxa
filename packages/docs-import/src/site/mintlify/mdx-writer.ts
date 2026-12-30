import type { BlockContent, Heading, Image, List, ListItem, Paragraph, PhrasingContent, Root, RootContent } from "mdast";
import type { MdxJsxAttribute, MdxJsxFlowElement, MdxJsxTextElement } from "mdast-util-mdx";
import remarkGfm from "remark-gfm";
import remarkMdx from "remark-mdx";
import remarkStringify from "remark-stringify";
import { unified } from "unified";

import { codeFromBlock, codeFromPre } from "./code-block";
import { propOf, stringPropOf, textOf, type CompiledElement, type CompiledEntry, type CompiledNode } from "./compiled-tree";
import { isIconAddress } from "../../icons";
import { toAttribute } from "./jsx-attributes";
import { markdownTable } from "./markdown-table";
import { authorName, authorProps } from "./mintlify-props";
import { isGeneratedId } from "./slug";

/** How the writer names the images and links of a page. */
export interface MdxWriterContext {
  /** The token of an image address, or the address unchanged. */
  image(address: string): string;
  /** A link as the repository writes it. */
  link(address: string): string;
}

/** A part that the writer could not copy. */
export interface MdxWriterIssue {
  detail: string;
  message: string;
}

export interface WrittenMdx {
  body: string;
  issues: MdxWriterIssue[];
}

/** Markdown elements that stand on their own lines. */
const FLOW_MARKDOWN = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "table", "thead", "tbody", "tr", "hr"]);
/** Components that Mintlify makes from Markdown blocks. */
const FLOW_COMPONENTS = new Set(["Heading", "CodeBlock", "Table"]);
/** Props that hold an image address, by element. */
const IMAGE_PROPS: Readonly<Record<string, ReadonlySet<string>>> = {
  img: new Set(["src"]),
  OptimizedImage: new Set(["src"]),
  Card: new Set(["img"]),
};

/** Props that hold an icon: the name of an icon, or the address of a picture, which the import copies. */
const ICON_PROPS: Readonly<Record<string, ReadonlySet<string>>> = {
  Card: new Set(["icon"]),
};

const stringifier = unified()
  .use(remarkMdx)
  .use(remarkGfm, { tablePipeAlign: false })
  .use(remarkStringify, { bullet: "-", bulletOrdered: ".", emphasis: "_", strong: "*", fence: "`", rule: "-", setext: false, listItemIndent: "one" });

type Role = "space" | "inline" | "flow" | "either";

/** Writes the Mintlify MDX of a page from its compiled tree. */
export function writeMintlifyMdx(nodes: readonly CompiledNode[], context: MdxWriterContext): WrittenMdx {
  const writer = new MdxWriter(context);
  const root: Root = { type: "root", children: writer.flow(nodes) };
  root.children.forEach(guardModuleKeyword);
  return { body: stringifier.stringify(root).trimEnd(), issues: writer.issues };
}

class MdxWriter {
  readonly issues: MdxWriterIssue[] = [];
  private readonly context: MdxWriterContext;

  constructor(context: MdxWriterContext) {
    this.context = context;
  }

  flow(nodes: readonly CompiledNode[]): BlockContent[] {
    const blocks: BlockContent[] = [];
    let run: CompiledNode[] = [];
    const closeRun = () => {
      const children = trimEdges(this.phrasing(run));
      if (children.length > 0) blocks.push({ type: "paragraph", children });
      run = [];
    };
    for (const node of nodes) {
      const role = roleOf(node);
      // A component next to text stands in its line, as an `<Icon />` in a list item.
      const joinsText = run.length > 0 && (role === "either" || (role === "space" && node.type === "text"));
      if (role === "inline" || joinsText) {
        run.push(node);
        continue;
      }
      if (node.type === "unsupported") {
        this.unsupported(node.source);
        continue;
      }
      if (node.type !== "element") continue;
      closeRun();
      blocks.push(...this.flowElement(node));
    }
    closeRun();
    return blocks;
  }

  phrasing(nodes: readonly CompiledNode[]): PhrasingContent[] {
    return nodes.flatMap((node): PhrasingContent[] => {
      if (node.type === "text") return node.value ? [{ type: "text", value: node.value }] : [];
      if (node.type === "unsupported") {
        this.unsupported(node.source);
        return [];
      }
      return this.phrasingElement(node);
    });
  }

  private flowElement(element: CompiledElement): BlockContent[] {
    const { name, kind } = element;
    if (kind === "markdown") {
      switch (name) {
        case "p":
          return [{ type: "paragraph", children: trimEdges(this.phrasing(element.children)) }];
        case "ul":
        case "ol":
          return [this.list(element)];
        case "blockquote":
          return [{ type: "blockquote", children: this.flow(element.children) }];
        case "hr":
          return [{ type: "thematicBreak" }];
        case "pre":
          return [codeFromPre(element)];
        case "table":
          return [markdownTable(element, (cells) => this.phrasing(cells)) ?? this.jsxFlow(element)];
        default:
          if (/^h[1-6]$/.test(name)) return [this.heading(element, Number(name[1]))];
      }
    }
    if (kind === "component") {
      if (name === "Heading") return [this.heading(element, Number(stringPropOf(element, "level") ?? propNumber(element, "level") ?? 2))];
      if (name === "CodeBlock") return [codeFromBlock(element)];
      if (name === "Table") {
        const table = markdownTable(element, (cells) => this.phrasing(cells));
        if (table) return [table];
      }
    }
    const image = this.markdownImage(element);
    if (image) return [{ type: "paragraph", children: [image] }];
    return [this.jsxFlow(element)];
  }

  private phrasingElement(element: CompiledElement): PhrasingContent[] {
    if (element.kind === "markdown") {
      const children = () => this.phrasing(element.children);
      switch (element.name) {
        case "a":
          // A link around blocks is the HTML tag that the author wrote.
          if (element.children.some((child) => child.type === "element" && child.kind === "html")) break;
          return [{ type: "link", url: this.context.link(stringPropOf(element, "href") ?? ""), title: stringPropOf(element, "title") ?? null, children: children() }];
        case "strong":
          return [{ type: "strong", children: children() }];
        case "em":
          return [{ type: "emphasis", children: children() }];
        case "del":
          return [{ type: "delete", children: children() }];
        case "code":
          return [{ type: "inlineCode", value: textOf(element.children) }];
        case "br":
          return [{ type: "break" }];
        case "img":
          return [this.markdownImage(element) ?? this.jsxText(element)];
        default:
          if (FLOW_MARKDOWN.has(element.name)) return children();
      }
    }
    return [this.markdownImage(element) ?? this.jsxText(element)];
  }

  private heading(element: CompiledElement, level: number): Heading {
    const depth = Math.min(6, Math.max(1, Math.trunc(level) || 2));
    const text = textOf(element.children);
    const id = stringPropOf(element, "id");
    if (id && !isGeneratedId(id, text)) {
      this.issues.push({ detail: `#${id}`, message: "This heading has an anchor of its own. Doxa makes the anchor from the heading text, so links to the old anchor open the top of the page." });
    }
    return { type: "heading", depth: depthOf(depth), children: trimEdges(this.phrasing(element.children)) };
  }

  private list(element: CompiledElement): List {
    const items = element.children.filter((child): child is CompiledElement => child.type === "element" && child.kind === "markdown" && child.name === "li");
    const listItems = items.map((item) => this.listItem(item));
    const start = propNumber(element, "start") ?? Number(stringPropOf(element, "start") ?? Number.NaN);
    const ordered = element.name === "ol";
    return {
      type: "list",
      ordered,
      ...(ordered && Number.isInteger(start) && start !== 1 ? { start } : {}),
      spread: listItems.some((item) => item.spread),
      children: listItems,
    };
  }

  private listItem(item: CompiledElement): ListItem {
    const first = item.children.find((child) => roleOf(child) !== "space");
    const isTask = first?.type === "element" && first.kind === "markdown" && first.name === "input" && stringPropOf(first, "type") === "checkbox";
    const children = isTask ? item.children.filter((child) => child !== first) : item.children;
    const checked = isTask ? propOf(first, "checked") : undefined;
    const spread = children.some((child) => child.type === "element" && child.kind === "markdown" && child.name === "p");
    return {
      type: "listItem",
      spread,
      ...(isTask ? { checked: checked?.kind === "boolean" && checked.value } : {}),
      children: this.flow(children),
    };
  }

  /** A Markdown image: an `<img>` with only an address, a text and a title. */
  private markdownImage(element: CompiledElement): Image | null {
    const isImage = (element.kind === "markdown" && element.name === "img") || (element.kind === "component" && element.name === "OptimizedImage");
    if (!isImage) return null;
    const props = authorProps(element);
    const src = stringPropOf(element, "src");
    if (src === undefined || !props.some(({ key }) => key === "alt") || props.some(({ key, value }) => !["src", "alt", "title"].includes(key) || value.kind !== "string")) return null;
    return { type: "image", url: this.context.image(src), alt: stringPropOf(element, "alt") ?? "", title: stringPropOf(element, "title") ?? null };
  }

  private jsxFlow(element: CompiledElement): BlockContent {
    const children = element.children;
    const roles = children.map(roleOf);
    const isFlow = roles.includes("flow") || (!roles.includes("inline") && roles.includes("either"));
    if (!isFlow && roles.some((role) => role !== "space")) {
      // Text right inside a component: Mintlify keeps it on the line of its tags.
      return { type: "paragraph", children: [this.jsxText(element)] } satisfies Paragraph;
    }
    const flow: MdxJsxFlowElement = { type: "mdxJsxFlowElement", name: authorName(element), attributes: this.attributes(element), children: isFlow ? this.flow(children) : [] };
    return flow;
  }

  private jsxText(element: CompiledElement): MdxJsxTextElement {
    return { type: "mdxJsxTextElement", name: authorName(element), attributes: this.attributes(element), children: trimEdges(this.phrasing(element.children)) };
  }

  private attributes(element: CompiledElement): MdxJsxAttribute[] {
    const name = authorName(element);
    const images = IMAGE_PROPS[element.name] ?? IMAGE_PROPS[name];
    const icons = ICON_PROPS[element.name] ?? ICON_PROPS[name];
    return authorProps(element).flatMap((entry): MdxJsxAttribute[] => {
      const attribute = toAttribute(this.withAddress(entry, images, icons));
      if (!attribute) {
        const source = entry.value.kind === "unsupported" ? entry.value.source : entry.key;
        this.issues.push({ detail: `<${name}> ${entry.key === "..." ? source : `${entry.key}=${source}`}`, message: "This prop is code, not a value, so it was left out." });
        return [];
      }
      return [attribute];
    });
  }

  private withAddress(entry: CompiledEntry, images: ReadonlySet<string> | undefined, icons: ReadonlySet<string> | undefined): CompiledEntry {
    if (entry.value.kind !== "string") return entry;
    const isPicture = images?.has(entry.key) || (icons?.has(entry.key) && isIconAddress(entry.value.value));
    if (isPicture) return { key: entry.key, value: { kind: "string", value: this.context.image(entry.value.value) } };
    if (entry.key === "href") return { key: entry.key, value: { kind: "string", value: this.context.link(entry.value.value) } };
    return entry;
  }

  private unsupported(source: string): void {
    this.issues.push({ detail: source, message: "This part of the page is code, not text, so it was left out." });
  }
}

function roleOf(node: CompiledNode): Role {
  if (node.type === "text") return /^\s*$/.test(node.value) ? "space" : "inline";
  if (node.type === "unsupported") return "space";
  if (node.kind === "markdown") return FLOW_MARKDOWN.has(node.name) ? "flow" : "inline";
  return node.kind === "component" && FLOW_COMPONENTS.has(node.name) ? "flow" : "either";
}

function propNumber(element: CompiledElement, key: string): number | undefined {
  const value = propOf(element, key);
  return value?.kind === "number" ? value.value : undefined;
}

function depthOf(level: number): Heading["depth"] {
  return level <= 1 ? 1 : level === 2 ? 2 : level === 3 ? 3 : level === 4 ? 4 : level === 5 ? 5 : 6;
}

/** A paragraph does not start or end with white space in Markdown. */
function trimEdges(children: PhrasingContent[]): PhrasingContent[] {
  const result = [...children];
  const first = result[0];
  if (first?.type === "text") result[0] = { ...first, value: first.value.replace(/^\s+/, "") };
  const last = result.at(-1);
  if (last?.type === "text") result[result.length - 1] = { ...last, value: last.value.replace(/\s+$/, "") };
  return result.filter((child) => child.type !== "text" || child.value !== "");
}

/** A paragraph that starts with the word `import` or `export` reads as JavaScript in MDX. */
function guardModuleKeyword(node: RootContent): void {
  if (node.type !== "paragraph") return;
  const first = node.children[0];
  const match = first?.type === "text" ? /^(import|export)\b/.exec(first.value) : null;
  if (!first || first.type !== "text" || !match) return;
  node.children = [{ type: "html", value: `&#${match[1]!.charCodeAt(0)};` }, { type: "text", value: first.value.slice(1) }, ...node.children.slice(1)];
}
