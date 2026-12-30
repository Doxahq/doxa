import { resolveEmbedUrl, splitImageOptions, withImageOptions, type ImageOptions } from "@doxahq/mdx-runtime";

import type { ImageRegistry } from "../images";
import { decodePath, type LinkResolver, type LinkResult } from "../links";
import { component, isComponent, isPhrasing, lineText, link, paragraph, strong, text, type MdNode, type Props } from "../markdown/nodes";
import { tidyPhrasing, toFlow, toPhrasing } from "../markdown/normalize";
import type { SpecRegistry } from "../openapi/spec";
import { reportedIcon, type ImportReport } from "../report";
import type { Repository } from "../repository";
import type { PagePlan, SitePlan } from "../site-plan";
import { groupApiParams } from "./api-fields";
import { cardGrid } from "./cards";
import { convertCode } from "./code";
import { replaceEmojiShortcodes } from "./emoji";
import { gitbookBlocks } from "./gitbook-blocks";
import { htmlElements } from "./html-elements";
import { mintlifyComponents } from "./mintlify-components";
import { withCaption } from "./tables";
import { unknownComponent } from "./unknown-component";

/** What all pages of one site share. */
export interface SiteContext {
  readonly plan: SitePlan;
  readonly repository: Repository;
  readonly links: LinkResolver;
  readonly images: ImageRegistry;
  readonly specs: SpecRegistry;
  readonly report: ImportReport;
  /** Reads the text of a file, or a description in Markdown, into source nodes. */
  readonly parse: (source: string) => MdNode[];
  /** The source of a snippet, with the values and snippets that it imports. */
  readonly readSnippet: (path: string) => { nodes: MdNode[]; scope: Scope } | null;
}

/** What a page or a snippet can name: text values, and other snippet files. */
export interface Scope {
  values: ReadonlyMap<string, string>;
  /** Component name → repository path of its file. */
  components: ReadonlyMap<string, string>;
}

export type ElementConverter = (element: MdNode, page: PageConverter) => MdNode[];

const MAX_INCLUDE_DEPTH = 8;
/** Snippets in snippets can grow a page without limit. */
const MAX_INCLUDES_PER_PAGE = 300;

export const EMPTY_SCOPE: Scope = { values: new Map(), components: new Map() };

/** Converts the source nodes of one page. Block converters call back into it for what they hold. */
export class PageConverter {
  readonly site: SiteContext;
  readonly page: PagePlan;
  private readonly file: string;
  private readonly scope: Scope;
  private readonly includePath: readonly string[];
  private readonly definitions = new Map<string, MdNode>();
  private readonly footnotes: MdNode[];
  private readonly budget: { includes: number };

  constructor(site: SiteContext, page: PagePlan, scope: Scope, parent?: { from: PageConverter; file: string }) {
    this.site = site;
    this.page = page;
    this.scope = scope;
    this.file = parent?.file ?? page.sourcePath;
    this.includePath = parent ? [...parent.from.includePath, parent.file] : [page.sourcePath];
    this.footnotes = parent?.from.footnotes ?? [];
    this.budget = parent?.from.budget ?? { includes: 0 };
  }

  /** True for the page of one API endpoint, which has its own layout. */
  get isApiPage(): boolean {
    return this.page.operation !== undefined;
  }

  /** All blocks of the page. */
  convertPage(nodes: MdNode[]): MdNode[] {
    const flow = finishFlow(toFlow(this.convertWithDefinitions(nodes)));
    if (this.footnotes.length > 0) flow.push({ type: "thematicBreak" }, ...this.footnotes);
    return flow;
  }

  private convertWithDefinitions(nodes: MdNode[]): MdNode[] {
    this.collectDefinitions(nodes);
    return this.convert(nodes);
  }

  private collectDefinitions(nodes: readonly MdNode[]): void {
    for (const node of nodes) {
      if (node.type === "definition" && node.identifier) this.definitions.set(node.identifier, node);
      else if (node.children) this.collectDefinitions(node.children);
    }
  }

  /** The Doxa nodes for source nodes. Blocks and inline nodes can be mixed: see `toFlow`. */
  convert(nodes: readonly MdNode[] | undefined): MdNode[] {
    return (nodes ?? []).flatMap((node) => this.convertNode(node));
  }

  convertFlow(nodes: readonly MdNode[] | undefined): MdNode[] {
    return finishFlow(toFlow(this.convert(nodes)));
  }

  /** Inline nodes on one line, for a heading, a table cell or a link. */
  convertLine(nodes: readonly MdNode[] | undefined): MdNode[] {
    return tidyPhrasing(withoutBreaks(toPhrasing(this.convert(nodes))));
  }

  /** GitBook puts a picture that stands alone in the middle, and shows its text below it. */
  private convertPicture(picture: MdNode): MdNode[] {
    const image = withImageDefaults(this.convert([picture]), { align: "center" });
    const isImage = image.length === 1 && image[0]!.type === "image";
    return withCaption(toFlow(image), isImage && picture.alt?.trim() ? [text(picture.alt.trim())] : []);
  }

  /** The plain text of source nodes, for a title. */
  textOf(nodes: readonly MdNode[] | undefined): string {
    return lineText(this.convertLine(nodes));
  }

  private convertNode(node: MdNode): MdNode[] {
    switch (node.type) {
      case "text":
        return [text(this.site.plan.tool === "gitbook" ? replaceEmojiShortcodes(node.value ?? "") : (node.value ?? ""))];
      case "expression":
        return this.convertExpression(node.value ?? "");
      case "element":
        return this.convertElement(node);
      case "paragraph": {
        const pictures = this.site.plan.tool === "gitbook" ? lonePictures(node) : [];
        if (pictures.length > 0) return pictures.flatMap((picture) => this.convertPicture(picture));
        const children = withInlineImages(this.convert(node.children), this.site.plan.tool === "gitbook");
        if (!children.every(isPhrasing)) return toFlow(children);
        const line = tidyPhrasing(children);
        if (line.length === 0) return [];
        return [paragraph(line)];
      }
      case "heading": {
        const children = this.convertLine(node.children);
        return children.length > 0 ? [{ type: "heading", depth: Math.max(2, node.depth ?? 2), children }] : [];
      }
      case "link":
        return this.convertLink(node.url ?? "", node.children);
      case "image":
        return this.convertImage(node.url ?? "", node.alt ?? "", node.title ?? undefined);
      case "linkReference": {
        const definition = this.definitions.get(node.identifier ?? "");
        return definition ? this.convertLink(definition.url ?? "", node.children) : this.convert(node.children);
      }
      case "imageReference": {
        const definition = this.definitions.get(node.identifier ?? "");
        return definition ? this.convertImage(definition.url ?? "", node.alt ?? "") : [];
      }
      case "definition":
      case "html":
        return [];
      case "code":
        return convertCode(node);
      case "footnoteReference":
        return [text(`[${node.identifier}]`)];
      case "footnoteDefinition":
        this.footnotes.push(...toFlow([text(`[${node.identifier}] `), ...this.convertInlineFirst(node.children)]));
        return [];
      case "list": {
        const items = (node.children ?? []).filter((item) => item.type === "listItem");
        return [{ ...node, children: items.map((item) => ({ ...item, children: this.convertFlow(item.children) })) }];
      }
      case "blockquote":
        return this.convertQuote(node);
      case "table":
        return [{
          type: "table",
          align: node.align,
          children: (node.children ?? []).map((row) => ({
            type: "tableRow",
            children: (row.children ?? []).map((cell) => ({ type: "tableCell", children: this.convertLine(cell.children) })),
          })),
        }];
      case "strong":
      case "emphasis":
      case "delete": {
        const children = toPhrasing(this.convert(node.children));
        return children.length > 0 ? [{ type: node.type, children }] : [];
      }
      default:
        return node.children ? [{ ...node, children: this.convert(node.children) }] : [node];
    }
  }

  /** The nodes of the first paragraph join the text before them. */
  private convertInlineFirst(nodes: readonly MdNode[] | undefined): MdNode[] {
    const [first, ...rest] = this.convert(nodes);
    return first?.type === "paragraph" ? [...first.children!, ...rest] : first ? [first, ...rest] : [];
  }

  private convertQuote(node: MdNode): MdNode[] {
    const children = this.convertFlow(node.children);
    const first = children[0]?.type === "paragraph" ? children[0].children?.[0] : undefined;
    const alert = first?.type === "text" ? /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i.exec(first.value ?? "") : null;
    if (!alert) return children.length > 0 ? [{ type: "blockquote", children }] : [];
    first!.value = first!.value!.slice(alert[0].length);
    const kind = alert[1]!.toLowerCase();
    const type = kind === "caution" ? "danger" : kind === "warning" ? "warning" : kind === "tip" ? "success" : "note";
    return [note(type, toFlow(children), kind.charAt(0).toUpperCase() + kind.slice(1))];
  }

  private convertExpression(code: string): MdNode[] {
    const value = this.scopeValue(code);
    if (value !== undefined) return [text(value)];
    // `/jobs/{ID}` in a page is text that the writer did not escape. In a snippet it is a prop without a value.
    if (this.includePath.length === 1 && PLACEHOLDER.test(code)) return [text(`{${code}}`)];
    this.check("{…}", "Doxa pages cannot run JavaScript, so this expression was left out.");
    return [];
  }

  /** The value of `name` or `props.name` in the current file. */
  private scopeValue(code: string): string | undefined {
    const name = /^(?:props\.)?([A-Za-z_$][\w$]*)$/.exec(code.trim())?.[1];
    return name ? this.scope.values.get(name) : undefined;
  }

  private convertElement(element: MdNode): MdNode[] {
    const name = element.name ?? "";
    const resolved = { ...element, props: this.resolveProps(element.props ?? {}) };
    const snippet = this.scope.components.get(name);
    if (snippet && isSnippetPath(snippet)) return this.include(snippet, resolved.props, element.children);
    const converters = name.startsWith("gb:") ? gitbookBlocks : /^[a-z]/.test(name) ? htmlElements : mintlifyComponents;
    return (converters.get(name) ?? unknownComponent)(resolved, this);
  }

  private resolveProps(props: Props): Props {
    const resolved: Props = {};
    for (const [name, value] of Object.entries(props)) {
      resolved[name] = typeof value === "object" ? (this.scopeValue(value.code) ?? value) : value;
    }
    return resolved;
  }

  /** The text of a snippet file in place of the tag that names it. */
  include(path: string, props: Props = {}, children: readonly MdNode[] = []): MdNode[] {
    if (this.includePath.includes(path) || this.includePath.length > MAX_INCLUDE_DEPTH || this.budget.includes >= MAX_INCLUDES_PER_PAGE) {
      this.check(path, "This snippet includes itself, or the page has too many snippets. Its text was left out here.");
      return [];
    }
    this.budget.includes += 1;
    const snippet = this.site.readSnippet(path);
    if (!snippet) {
      this.check(path, "The snippet file does not exist in the source.");
      return [];
    }
    const values = new Map(snippet.scope.values);
    for (const [name, value] of Object.entries(props)) if (typeof value !== "object") values.set(name, String(value));
    const converter = new PageConverter(this.site, this.page, { ...snippet.scope, values }, { from: this, file: path });
    return [...converter.convertWithDefinitions(snippet.nodes), ...this.convert(children)];
  }

  /** Source nodes with the text of the snippets in place of their tags. */
  withSnippets(nodes: readonly MdNode[]): MdNode[] {
    return nodes.flatMap((node) => {
      const path = node.type === "element" ? this.scope.components.get(node.name ?? "") : undefined;
      if (path && !this.includePath.includes(path)) return this.site.readSnippet(path)?.nodes ?? [];
      return node.children ? [{ ...node, children: this.withSnippets(node.children) }] : [node];
    });
  }

  /** The repository path of a file that a block names, from the current file or the docs folder. */
  findFile(path: string): string | undefined {
    return this.site.links.findSourceFile(decodePath(path), this.file) ?? undefined;
  }

  titleOf(href: string | undefined): string | undefined {
    return href ? this.site.links.pageAt(href)?.title : undefined;
  }

  /** Resolves a link from a link or a component prop, and reports a broken one. */
  resolveLink(url: string): LinkResult {
    const result = this.site.links.resolve(url, this.file, this.page);
    if ("problem" in result) {
      this.site.report.brokenLinks.add({ sourcePath: this.file, href: this.page.href, detail: url || "(empty)", message: result.problem });
    }
    return result;
  }

  /** The `href` prop of a component. Undefined for a broken link. */
  resolveHref(url: string | undefined): string | undefined {
    if (!url) return undefined;
    const result = this.resolveLink(url);
    return "url" in result ? result.url : undefined;
  }

  convertLink(url: string, children: readonly MdNode[] | undefined): MdNode[] {
    const content = this.convertLine(children);
    // A link in a link is not valid. The inner one wins.
    if (hasLink(content)) return content;
    const result = this.resolveLink(url);
    if ("problem" in result) return content;
    // The renderer opens only these; any other address would lead nowhere.
    if (!/^(?:https?:|mailto:|#|\/)/i.test(result.url)) return content;
    return [link(result.url, content.length > 0 ? content : [text(result.page?.title ?? url)])];
  }

  /** The URL of an image for a page, or undefined when it cannot be used. The report names the reason. */
  resolveImage(rawUrl: string): string | undefined {
    const url = rawUrl.trim().replace(/^<|>$/g, "");
    if (/^https?:\/\//i.test(url)) return url;
    if (url.startsWith("//")) return `https:${url}`;
    if (!url || /^(?:data|blob):/i.test(url)) return undefined;
    const path = decodePath(url.replace(/[?#].*$/, ""));
    const found = this.site.links.findSourceFile(path, this.file) ?? this.site.links.findSourceFile(url, this.file);
    const result = found ? this.site.images.use(found) : { problem: "The image file is not in the repository." };
    if ("url" in result) return result.url;
    this.site.report.missingImages.add({ sourcePath: this.file, href: this.page.href, detail: url, message: result.problem });
    return undefined;
  }

  /** The URL of a drawing that the page holds itself, such as an `<svg>` icon. */
  useDrawing(svg: string): string | undefined {
    const result = this.site.images.useDrawing(svg);
    if ("url" in result) return result.url;
    this.site.report.missingImages.add({ sourcePath: this.file, href: this.page.href, detail: "<svg>", message: result.problem });
    return undefined;
  }

  convertImage(url: string, alt: string, title?: string, options: ImageOptions = {}): MdNode[] {
    const resolved = this.resolveImage(url);
    if (!resolved) return alt.trim() ? [text(alt.trim())] : [];
    // Doxa draws an image as wide as the text. The old tools draw it in the size of its file.
    const drawn: ImageOptions = options.width === undefined ? { width: "auto", ...options } : options;
    return [{ type: "image", url: withImageOptions(resolved, drawn), alt: alt.replace(/\s+/g, " ").trim(), title: title || null }];
  }

  /** The Doxa name of an icon. The report names an icon that Doxa does not have. */
  icon(value: unknown): string | undefined {
    return reportedIcon(value, this.site.report, this.page.sourcePath, this.page.href);
  }

  /** A video, or a card for any other address that a frame showed. */
  embed(url: string, caption: string): MdNode[] {
    if (resolveEmbedUrl(url)) return [component("Embed", { url, title: caption || undefined })];
    const href = this.resolveHref(url);
    if (!href) return caption ? [text(caption)] : [];
    return [component("Card", { title: caption || hostOf(href), href, external: /^https?:/.test(href) || undefined })];
  }

  /** Adds the page to the list of pages that a person must look at. */
  check(detail: string, message: string): void {
    this.site.report.pagesToCheck.add({ sourcePath: this.page.sourcePath, href: this.page.href, detail, message });
  }
}

/** Joins what belongs together only in Doxa: fields in one group, steps in one list, and cards in a row below each other. */
function finishFlow(flow: MdNode[]): MdNode[] {
  const joined: MdNode[] = [];
  const stacks = new Set<MdNode>();
  for (const node of flow.flatMap(splitThemePictures)) {
    const last = joined.at(-1);
    if (last && isComponent(node, "Step") && isComponent(last, "Step")) last.children!.push(...node.children!);
    else if (isComponent(node, "Card") && stacks.has(last!)) last!.children!.push(node);
    else if (isComponent(node, "Card") && isComponent(last, "Card")) {
      // Cards without a grid stand below each other.
      const [stack] = cardGrid([last!, node], 1);
      stacks.add(stack!);
      joined.splice(-1, 1, stack!);
    }
    else joined.push(node);
  }
  return groupApiParams(joined);
}

/**
 * A light and a dark version of one picture stand side by side in the source,
 * and the page shows only one of them. Each gets a line of its own, so the
 * editor shows each as an image. A row of badges without a color mode stays.
 */
function splitThemePictures(node: MdNode): MdNode[] {
  const pictures = node.type === "paragraph" ? lonePictures(node) : [];
  if (pictures.length < 2 || !pictures.every(hasColorMode)) return [node];
  return pictures.map((picture) => paragraph([picture]));
}

function hasColorMode(node: MdNode): boolean {
  return node.type === "image" && splitImageOptions(node.url ?? "").options?.theme !== undefined;
}

/** The callout shows no title when the source has none: an empty title turns off the one that Doxa writes by itself. */
export function note(type: "note" | "success" | "warning" | "danger", children: MdNode[], title = ""): MdNode {
  return component("Note", { title: title.replace(/:$/, ""), type }, children);
}

/** The widest image that counts as an icon in its line of text, in pixels and in percent of its size. */
const MAX_ICON_WIDTH = 64;
const MAX_ICON_ZOOM = 25;

/**
 * An image between words. GitBook draws each one in the line. Mintlify gives
 * every image a line of its own, so there only a small one counts as an icon.
 */
function withInlineImages(nodes: MdNode[], isAlwaysInline: boolean): MdNode[] {
  if (!nodes.some((node) => node.type === "image") || !nodes.some((node) => node.type !== "image" && lineText(node))) return nodes;
  return nodes.map((node) => {
    if (node.type !== "image") return node;
    const { url, options } = splitImageOptions(node.url!);
    const isSmall = (typeof options?.width === "number" && options.width <= MAX_ICON_WIDTH) || (options?.zoom ?? 100) <= MAX_ICON_ZOOM;
    return isAlwaysInline || isSmall ? { ...node, url: withImageOptions(url, { ...options, inline: true }) } : node;
  });
}

/** The pictures of a source paragraph that holds nothing else, written as `![text](file)`. */
export function lonePictures(node: MdNode): MdNode[] {
  if (node.type !== "paragraph") return [];
  const children = (node.children ?? []).filter((child) => child.type !== "text" || child.value?.trim());
  return children.every((child) => child.type === "image" || child.type === "imageReference") ? children : [];
}

/** The images in converted nodes, with other options. */
export function mapImageOptions(nodes: readonly MdNode[], change: (options: ImageOptions) => ImageOptions): MdNode[] {
  return nodes.map((node) => {
    if (node.type === "image") {
      const { url, options } = splitImageOptions(node.url!);
      return { ...node, url: withImageOptions(url, change(options ?? {})) };
    }
    return node.children ? { ...node, children: mapImageOptions(node.children, change) } : node;
  });
}

/** Options for the images that do not set them themselves. */
export function withImageDefaults(nodes: readonly MdNode[], defaults: ImageOptions): MdNode[] {
  return mapImageOptions(nodes, (options) => ({ ...defaults, ...options }));
}

export function boldLine(value: string): MdNode {
  return paragraph([strong(value)]);
}

/** One word, as in `{ID}` and `{{secretKey}}`. */
const PLACEHOLDER = /^\{?\s*[A-Za-z][\w-]{0,60}\s*\}?$/;

function hostOf(url: string): string {
  return /^https?:\/\/(?:www\.)?([^/?#]+)/i.exec(url)?.[1] ?? url;
}

function isSnippetPath(path: string): boolean {
  return /\.mdx?$/i.test(path);
}

function hasLink(nodes: readonly MdNode[]): boolean {
  return nodes.some((node) => node.type === "link" || (node.children !== undefined && hasLink(node.children)));
}

function withoutBreaks(nodes: MdNode[]): MdNode[] {
  return nodes.map((node) => {
    if (node.type === "break") return text(" ");
    return node.children ? { ...node, children: withoutBreaks(node.children) } : node;
  });
}
