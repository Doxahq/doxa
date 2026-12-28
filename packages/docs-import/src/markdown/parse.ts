import remarkGfm from "remark-gfm";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import { unified, type Processor } from "unified";

import { decodeEntities } from "../text";
import type { MdNode, Props } from "./nodes";
import { splitFences, splitInlineCode } from "./scan";
import { braceEnd, readExpression, scanAngleTag, scanLiquidTag, type SourceTag } from "./tags";

const mdxParser = unified().use(remarkParse).use(remarkMdx).use(remarkGfm);
const markdownParser = unified().use(remarkParse).use(remarkGfm);
const looseMdxParser = unified().use(remarkParse).use(remarkGfm).use(withoutIndentedCode);

/** MDX has no indented code: the text of a component is often indented. */
function withoutIndentedCode(this: Processor): void {
  const data: { micromarkExtensions?: unknown[] } = this.data();
  (data.micromarkExtensions ??= []).push({ disable: { null: ["codeIndented"] } });
}

/** Reads a Mintlify page. Throws when the source is not valid MDX; `parseLoose` reads that. */
export function parseMdx(source: string): MdNode[] {
  return fromMdx(mdxParser.parse(source).children as MdNode[]);
}

interface MdxAttribute {
  type: string;
  name?: string;
  value?: string | { value: string } | null;
}

function fromMdx(nodes: MdNode[]): MdNode[] {
  return nodes.flatMap((node): MdNode[] => {
    const children = node.children ? fromMdx(node.children) : undefined;
    switch (node.type) {
      case "mdxJsxFlowElement":
      case "mdxJsxTextElement":
        if (!node.name) return children ?? [];
        return [{ type: "element", name: node.name, props: readMdxProps(node.attributes as MdxAttribute[] | undefined), children: children ?? [] }];
      case "mdxTextExpression":
      case "mdxFlowExpression":
        return expressionNodes(node.value ?? "");
      case "mdxjsEsm":
        return [];
      default:
        if (children) node.children = children;
        return [node];
    }
  });
}

function readMdxProps(attributes: MdxAttribute[] | undefined): Props {
  const props: Props = {};
  for (const { type, name, value } of attributes ?? []) {
    if (type !== "mdxJsxAttribute" || !name || name === "__proto__") continue;
    props[name] = value === null || value === undefined ? true : typeof value === "string" ? value : readExpression(value.value);
  }
  return props;
}

function expressionNodes(source: string): MdNode[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").trim();
  if (!code) return [];
  const value = readExpression(code);
  if (typeof value === "object") return [{ type: "expression", value: code }];
  return typeof value === "boolean" ? [] : [{ type: "text", value: String(value) }];
}

export interface LooseOptions {
  /** `{% … %}` blocks are GitBook blocks. */
  liquid: boolean;
  /** The page is MDX: no indented code, and `{…}` is an expression. */
  mdx: boolean;
}

/**
 * Reads Markdown that is not MDX: a GitBook page, or a Mintlify page that the
 * MDX parser refuses. It never throws. Tags become elements when they close,
 * and stay text when they are prose, such as `<YOUR_TOKEN>`.
 */
export function parseLoose(source: string, options: LooseOptions): MdNode[] {
  return new LooseParser(options).parse(source);
}

/** A tag that must start its own block, so the paragraph around it ends. */
const BLOCK_MARK = /^<!--doxa-tag:(\d+)-->/;
const INLINE_MARK = /^<doxa-tag n="(\d+)"\/>/;
const ANY_MARK = /<!--doxa-tag:(\d+)-->|<doxa-tag n="(\d+)"\/>/g;

const INLINE_COMPONENTS = new Set(["Icon", "Tooltip", "Badge", "Color"]);

const GITBOOK_BLOCKS = new Set([
  "hint", "tabs", "tab", "stepper", "step", "code", "content-ref", "page-ref", "embed", "file", "include", "columns",
  "column", "swagger", "swagger-description", "swagger-parameter", "swagger-response", "openapi", "openapi-operation",
  "openapi-webhook", "openapi-schemas", "api-method", "api-method-summary", "api-method-description", "api-method-spec",
  "api-method-request", "api-method-path-parameters", "api-method-query-parameters", "api-method-headers",
  "api-method-body-parameters", "api-method-parameter", "api-method-response", "api-method-response-example",
  "api-method-response-example-description", "updates", "update", "if", "else", "math", "raw", "carousel", "prompt",
]);

/** GitBook blocks that need no end tag. */
const OPTIONAL_END = new Set([
  "gb:embed", "gb:file", "gb:include", "gb:content-ref", "gb:page-ref", "gb:swagger", "gb:openapi", "gb:openapi-operation",
  "gb:openapi-webhook", "gb:openapi-schemas", "gb:else",
]);

const HTML_TAGS = new Set([
  "a", "abbr", "article", "aside", "audio", "b", "big", "blockquote", "br", "button", "caption", "center", "cite", "code", "col",
  "colgroup", "dd", "del", "details", "div", "dl", "dt", "em", "figcaption", "figure", "font", "footer", "h1", "h2", "h3",
  "h4", "h5", "h6", "header", "hr", "i", "iframe", "img", "ins", "kbd", "li", "main", "mark", "nav", "nobr", "ol", "p",
  "picture", "pre", "q", "s", "samp", "script", "section", "small", "source", "span", "strike", "strong", "style", "sub",
  "summary", "sup", "svg", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "tt", "u", "ul", "var", "video", "wbr",
]);
const VOID_TAGS = new Set(["br", "col", "hr", "img", "source", "wbr"]);
/** Tags whose content is not Markdown. */
const RAW_TEXT_TAGS = new Set(["pre", "script", "style", "svg", "code"]);
/** Opening one of these closes an open one of the same list. */
const SIBLING_TAGS: readonly ReadonlySet<string>[] = [
  new Set(["p"]), new Set(["li"]), new Set(["td", "th"]), new Set(["tr"]), new Set(["dt", "dd"]),
  new Set(["gb:tabs"]), new Set(["gb:tab"]), new Set(["gb:stepper"]), new Set(["gb:step"]),
];

type StreamItem = { node: MdNode } | { tag: SourceTag };

class LooseParser {
  private readonly tags: SourceTag[] = [];
  private readonly options: LooseOptions;
  private depth = 0;

  constructor(options: LooseOptions) {
    this.options = options;
  }

  parse(source: string): MdNode[] {
    const closedNames = new Set([...source.matchAll(/<\/([A-Z][\w.]*)\s*>/g)].map((match) => match[1]!));
    const marked = splitFences(source)
      .map((span) => (span.code ? span.text : this.markTags(span.text, closedNames)))
      .join("");
    return this.parseMarked(marked);
  }

  private parseMarked(source: string): MdNode[] {
    const parser = this.options.mdx ? looseMdxParser : markdownParser;
    return this.assemble(parser.parse(source).children as MdNode[], true);
  }

  /** Replaces block tags by HTML comments, which Markdown keeps apart from the text around them. */
  private markTags(prose: string, closedNames: ReadonlySet<string>): string {
    const codeEnds = new Map<number, number>();
    let offset = 0;
    for (const span of splitInlineCode(prose)) {
      if (span.code) codeEnds.set(offset, offset + span.text.length);
      offset += span.text.length;
    }
    let output = "";
    let position = 0;
    const candidate = /`+|\{%|\{\/\*|\{|<(?=[A-Za-z/])/g;
    for (let match = candidate.exec(prose); match; match = candidate.exec(prose)) {
      const start = match.index;
      let end: number | null = null;
      let replacement: string | null = null;
      if (match[0].startsWith("`")) {
        candidate.lastIndex = codeEnds.get(start) ?? start + match[0].length;
        continue;
      }
      if (match[0] === "{%") {
        if (!this.options.liquid) continue;
        const scanned = scanLiquidTag(prose, start);
        if (!scanned || !this.isGitbookBlock(scanned.tag, prose, start, scanned.end)) continue;
        output += prose.slice(position, start);
        output += this.blockMark(scanned.tag, output, prose, scanned.end);
        position = afterSpaces(prose, scanned.end);
        candidate.lastIndex = position;
        continue;
      }
      if (match[0] === "{/*" || match[0] === "{") {
        if (!this.options.mdx) continue;
        if (match[0] === "{/*") {
          const close = prose.indexOf("*/", start);
          const brace = close < 0 ? -1 : prose.indexOf("}", close);
          if (brace < 0) continue;
          end = brace + 1;
          replacement = "";
        } else {
          end = braceEnd(prose, start, Math.min(prose.length, start + 200));
          const value = end === null ? null : readExpression(prose.slice(start + 1, end - 1));
          if (typeof value !== "string") continue;
          replacement = value;
        }
      } else {
        const scanned = scanAngleTag(prose, start);
        if (!scanned) continue;
        const { tag } = scanned;
        const isComponent = /^[A-Z]/.test(tag.name) && (tag.kind === "void" || closedNames.has(tag.name));
        if (!isComponent && !(this.options.mdx && HTML_TAGS.has(tag.name) && tag.raw.includes("{"))) {
          candidate.lastIndex = scanned.end;
          continue;
        }
        output += prose.slice(position, start);
        const alone = isLineStart(output) || /^[ \t]*(?:\n|$)/.test(prose.slice(scanned.end, scanned.end + 200));
        if (alone && !INLINE_COMPONENTS.has(tag.name)) {
          output += this.blockMark(tag, output, prose, scanned.end);
          position = afterSpaces(prose, scanned.end);
        } else {
          output += `<doxa-tag n="${this.tags.push(tag) - 1}"/>`;
          position = scanned.end;
        }
        candidate.lastIndex = position;
        continue;
      }
      output += prose.slice(position, start) + replacement;
      position = end!;
      candidate.lastIndex = position;
    }
    return output + prose.slice(position);
  }

  /** A `{% … %}` in a sentence or a table is prose, for example in a page about templates. */
  private isGitbookBlock(tag: SourceTag, prose: string, start: number, end: number): boolean {
    const lineStart = prose.lastIndexOf("\n", start - 1) + 1;
    const lineEnd = prose.indexOf("\n", end);
    const before = prose.slice(lineStart, start);
    if (/^\s*\|/.test(before)) return false;
    if (GITBOOK_BLOCKS.has(tag.name.slice(3))) return true;
    return !before.trim() && !prose.slice(end, lineEnd < 0 ? undefined : lineEnd).trim();
  }

  private blockMark(tag: SourceTag, output: string, prose: string, end: number): string {
    const line = output.slice(output.lastIndexOf("\n") + 1);
    const indent = /^[ \t]*(?:(?:[*+-]|\d{1,9}[.)])[ \t]+)*/.exec(line)![0].replace(/[^ \t]/g, " ");
    const quote = /^[ \t]*>[ \t]?/.exec(line)?.[0] ?? "";
    const before = isLineStart(output) ? "" : `\n${quote || indent}`;
    const rest = afterSpaces(prose, end);
    const after = rest >= prose.length || prose[rest] === "\n" ? "" : `\n${quote || indent}`;
    return `${before}<!--doxa-tag:${this.tags.push(tag) - 1}-->${after}`;
  }

  /** Turns the tags among sibling nodes into elements that hold the nodes between them. */
  private assemble(nodes: MdNode[], isFlow: boolean): MdNode[] {
    const items: StreamItem[] = [];
    let hasTags = false;
    for (const node of nodes) {
      if (node.type === "html") {
        hasTags = true;
        items.push(...this.readHtml(node.value ?? "", isFlow));
      } else {
        items.push(...this.readNode(node));
      }
    }
    return hasTags ? this.nest(items) : items.map((item) => ("node" in item ? item.node : { type: "text", value: item.tag.raw }));
  }

  private readNode(node: MdNode): StreamItem[] {
    if (node.type === "code" || node.type === "inlineCode") {
      const value = node.value ?? "";
      const isIndented = node.type === "code" && !node.lang && /<!--doxa-tag:\d+-->/.test(value);
      // A list item with too much indentation makes "code" of a GitBook block.
      if (isIndented && this.depth < 5) return this.reparse(value).map((child) => ({ node: child }));
      node.value = this.restoreTags(value);
      return [{ node }];
    }
    if (node.children) node.children = this.assemble(node.children, FLOW_PARENTS.has(node.type));
    return [{ node }];
  }

  private reparse(source: string): MdNode[] {
    this.depth += 1;
    const nodes = this.parseMarked(source);
    this.depth -= 1;
    return nodes;
  }

  private restoreTags(value: string): string {
    return value.includes("doxa-tag")
      ? value.replace(ANY_MARK, (match, block?: string, inline?: string) => this.tags[Number(block ?? inline)]?.raw ?? match)
      : value;
  }

  private readHtml(html: string, isFlow: boolean): StreamItem[] {
    const items: StreamItem[] = [];
    let position = 0;
    const pushText = (end: number) => {
      if (end > position) items.push(...this.readHtmlText(html.slice(position, end), isFlow));
    };
    for (let start = html.indexOf("<"); start >= 0; start = html.indexOf("<", Math.max(start + 1, position))) {
      if (start < position) continue;
      const mark = BLOCK_MARK.exec(html.slice(start, start + 40)) ?? INLINE_MARK.exec(html.slice(start, start + 40));
      const tag = mark ? this.tags[Number(mark[1])] : undefined;
      if (mark && tag) {
        pushText(start);
        position = start + mark[0].length;
        items.push({ tag });
        continue;
      }
      if (html.startsWith("<!--", start) || html.startsWith("<!", start) || html.startsWith("<?", start)) {
        const isComment = html.startsWith("<!--", start);
        const end = html.indexOf(isComment ? "-->" : ">", start + 2);
        pushText(start);
        position = end < 0 ? html.length : end + (isComment ? 3 : 1);
        continue;
      }
      const scanned = scanAngleTag(html, start);
      if (!scanned) continue;
      pushText(start);
      position = scanned.end;
      const name = scanned.tag.name.toLowerCase();
      const normalized = HTML_TAGS.has(name) ? { ...scanned.tag, name } : scanned.tag;
      if (normalized.kind === "open" && RAW_TEXT_TAGS.has(name)) {
        const close = html.toLowerCase().indexOf(`</${name}`, position);
        const closeEnd = close < 0 ? -1 : html.indexOf(">", close);
        if (closeEnd >= 0) {
          const value = decodeEntities(html.slice(position, close).replace(/<[^<>]{0,2000}>/g, ""));
          items.push({ node: { type: "element", name, props: normalized.props, children: [{ type: "text", value }] } });
          position = closeEnd + 1;
          continue;
        }
      }
      items.push({ tag: normalized });
    }
    pushText(html.length);
    return items;
  }

  private readHtmlText(value: string, isFlow: boolean): StreamItem[] {
    if (!isFlow) return [{ node: { type: "text", value: decodeEntities(value) } }];
    if (!value.trim()) return value.includes("\n") ? [] : [{ node: { type: "text", value: " " } }];
    if (this.depth < 5 && looksLikeMarkdown(value)) {
      return this.reparse(dedent(value)).map((node) => ({ node }));
    }
    return [{ node: { type: "text", value: decodeEntities(value.replace(/\s+/g, " ")) } }];
  }

  private nest(items: StreamItem[]): MdNode[] {
    const hasEnd = this.optionalEnds(items);
    const root: MdNode[] = [];
    const stack: { tag: SourceTag; children: MdNode[] }[] = [];
    const add = (...nodes: MdNode[]) => (stack.at(-1)?.children ?? root).push(...nodes);
    const closeTop = (isClosed: boolean) => {
      const { tag, children } = stack.pop()!;
      if (isClosed) add({ type: "element", name: tag.name, props: tag.props, children });
      else if (HTML_TAGS.has(tag.name) || tag.name.startsWith("gb:")) {
        // Without its end tag, a list or a block must not take in the next chapter.
        const heading = children.findIndex((child, index) => index > 0 && child.type === "heading");
        const end = heading < 0 ? children.length : heading;
        add({ type: "element", name: tag.name, props: tag.props, children: children.slice(0, end) }, ...children.slice(end));
      } else {
        add({ type: "text", value: tag.raw }, ...children);
      }
    };
    items.forEach((item, index) => {
      if ("node" in item) {
        add(item.node);
        return;
      }
      const { tag } = item;
      if (tag.kind === "void" || (tag.kind === "open" && (VOID_TAGS.has(tag.name) || (OPTIONAL_END.has(tag.name) && !hasEnd.has(index))))) {
        add({ type: "element", name: tag.name, props: tag.props, children: [] });
        return;
      }
      if (tag.kind === "open") {
        const siblings = SIBLING_TAGS.find((names) => names.has(tag.name));
        if (siblings && stack.length > 0 && siblings.has(stack.at(-1)!.tag.name)) closeTop(true);
        stack.push({ tag, children: [] });
        return;
      }
      let depth = stack.length - 1;
      while (depth >= 0 && stack[depth]!.tag.name !== tag.name) depth -= 1;
      if (depth < 0) {
        const isKnown = HTML_TAGS.has(tag.name) || /^(?:gb:|[A-Z])/.test(tag.name);
        if (!isKnown) add({ type: "text", value: tag.raw });
        return;
      }
      while (stack.length > depth + 1) closeTop(false);
      closeTop(true);
    });
    while (stack.length > 0) closeTop(false);
    return root;
  }

  /** The indexes of tags with an optional end that do have one. */
  private optionalEnds(items: StreamItem[]): Set<number> {
    const nearest = new Map<string, "open" | "close">();
    const found = new Set<number>();
    for (let index = items.length - 1; index >= 0; index -= 1) {
      const item = items[index]!;
      if (!("tag" in item) || !OPTIONAL_END.has(item.tag.name)) continue;
      if (item.tag.kind === "close") nearest.set(item.tag.name, "close");
      else {
        if (nearest.get(item.tag.name) === "close") found.add(index);
        nearest.set(item.tag.name, "open");
      }
    }
    return found;
  }
}

const FLOW_PARENTS = new Set(["root", "blockquote", "list", "listItem", "footnoteDefinition"]);

function isLineStart(output: string): boolean {
  return /^[ \t]*(?:(?:[>*+-]|\d{1,9}[.)])[ \t]+)*$/.test(output.slice(output.lastIndexOf("\n") + 1));
}

function afterSpaces(value: string, index: number): number {
  let end = index;
  while (value[end] === " " || value[end] === "\t") end += 1;
  return end;
}

function looksLikeMarkdown(value: string): boolean {
  return /\*\*|`|\]\(|\n[ \t]*\n|(?:^|\n)[ \t]*(?:[-*+]|\d{1,9}\.|#{1,6})[ \t]/.test(value);
}

/** Takes the common indentation off, so an indented block does not read as code. */
function dedent(value: string): string {
  const lines = value.split("\n");
  let indent = Infinity;
  for (const line of lines) if (line.trim()) indent = Math.min(indent, /^[ \t]*/.exec(line)![0].length);
  // The first line follows a tag, so its indentation is not the block's.
  if (indent === 0 && lines.length > 1 && !/^\s/.test(lines[0]!)) {
    const rest = dedent(lines.slice(1).join("\n"));
    return `${lines[0]}\n${rest}`;
  }
  return Number.isFinite(indent) && indent > 0 ? lines.map((line) => line.slice(indent)).join("\n") : value;
}
