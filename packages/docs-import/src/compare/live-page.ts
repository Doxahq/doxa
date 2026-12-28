import type { AnyNode, Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import { BlockWriter, imageName, squash, squashCode, type PageFacts, type PageLink } from "./page-facts";
import { linkTarget, type SiteAddress } from "./site-address";

/** The element with the content of a page, for each design of the two docs tools. */
const CONTENT_ROOTS: readonly ((element: Element) => boolean)[] = [
  ({ attribs }) => attribs.id === "gitbook-main-content",
  ({ attribs }) => attribs["data-layout-item"] === "content",
  ({ attribs }) => attribs.id === "content-area",
];
/** Elements that hold no text of the author. */
const SILENT_TAGS: ReadonlySet<string> = new Set(["button", "footer", "input", "nav", "noscript", "script", "select", "style", "svg", "template", "textarea"]);
const SILENT_LAYOUT: ReadonlySet<string> = new Set(["eyebrow", "feedback", "footer", "page-actions", "pagination", "side-panel", "toc"]);
const BLOCK_TAGS: ReadonlySet<string> = new Set([
  "article", "aside", "blockquote", "dd", "details", "div", "dl", "dt", "figcaption", "figure", "header", "hr", "li", "main", "ol", "p", "pre", "section",
  "summary", "table", "tbody", "td", "th", "thead", "tr", "ul",
]);

/** Reads what a visitor sees on a live GitBook or Mintlify page. Null when the page has another shape. */
export function readLivePage(html: string, page: { url: string; site: SiteAddress }): PageFacts | null {
  const document = parseDocument(html);
  const root = findRoot(document.children);
  if (!root) return null;
  const reader = new LivePageReader(page);
  reader.readAll(contentOf(root));
  reader.writer.flush();
  const { writer, code, links, images, icons, media, isEndpoint } = reader;
  const { visible, hidden } = textOf(document.children);
  return {
    blocks: writer.blocks,
    code,
    links,
    images,
    icons,
    media,
    isEndpoint,
    text: squash(visible),
    hidden,
    codeText: code.map(squashCode).join("\n"),
  };
}

/**
 * GitBook puts the previous and next page, the date and the feedback buttons
 * into the same element, after the header and the content.
 */
function contentOf(root: Element): AnyNode[] {
  if (root.attribs.id !== "gitbook-main-content") return root.children;
  const column = root.children.find(isElement)?.children.filter(isElement) ?? [];
  const header = column.findIndex(({ name }) => name === "header");
  return column.slice(0, header + 2);
}

function findRoot(nodes: readonly AnyNode[]): Element | null {
  for (const isRoot of CONTENT_ROOTS) {
    const root = findElement(nodes, isRoot);
    if (root) return root;
  }
  return null;
}

/** In document order, without recursion: a page can be nested very deep. */
function findElement(nodes: readonly AnyNode[], matches: (element: Element) => boolean): Element | null {
  const stack = [...nodes].reverse();
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (!isElement(node)) continue;
    if (matches(node)) return node;
    for (let index = node.children.length - 1; index >= 0; index--) stack.push(node.children[index]!);
  }
  return null;
}

class LivePageReader {
  readonly writer = new BlockWriter();
  readonly code: string[] = [];
  readonly links: PageLink[] = [];
  readonly images = new Map<string, string>();
  readonly icons = new Set<string>();
  readonly media: string[] = [];
  isEndpoint = false;
  private readonly page: { url: string; site: SiteAddress };

  constructor(page: { url: string; site: SiteAddress }) {
    this.page = page;
  }

  readAll(nodes: readonly AnyNode[]): void {
    for (const node of nodes) this.read(node);
  }

  private read(node: AnyNode): void {
    if (node.type === "text") return this.writer.add(node.data);
    if (!isElement(node)) return;
    const { name, attribs, children } = node;
    const isTitle = isOpenerButton(node);
    if (!isTitle && isSilent(node)) return;
    if (attribs["data-component-part"] === "expandable-button") return this.addExpandableTitle(children);

    if (name === "pre") {
      this.writer.flush();
      this.code.push(visibleText(children));
      return;
    }
    if (name === "br") return this.writer.add(" ");
    if (name === "iframe" || name === "video") {
      this.media.push(attribs.src ?? findElement(children, ({ name: child }) => child === "source")?.attribs.src ?? "");
      return;
    }
    if (name === "img") return this.addImage(node);
    if (attribs["data-cfemail"]) return this.writer.add(decodeEmail(attribs["data-cfemail"]));
    if (name === "a" && attribs.href && isEmbedCard(node)) return void this.media.push(attribs.href);
    if (name === "a" && attribs.href && !attribs.href.startsWith("/cdn-cgi/")) {
      // "Suggest edits" and "Raise issue" below a Mintlify page.
      if (/^https:\/\/github\.com\/[^/]+\/[^/]+\/(?:edit\/|issues\/new\?title=)/.test(attribs.href)) return;
      this.links.push({ text: visibleText(children).replace(/\s+/g, " ").trim(), target: linkTarget(attribs.href, this.page) });
    }
    const isHeading = /^h[1-6]$/.test(name);
    const isBlock = isHeading || isTitle || BLOCK_TAGS.has(name) || attribs["data-as"] === "p" || /^(?:cell|row|tab|tabpanel)$/.test(attribs.role ?? "") || isFieldLabel(node);
    if (isBlock) this.writer.flush();
    this.readAll(isTitle ? withoutToggleWord(children) : children);
    if (isBlock) this.writer.flush(isHeading);
  }

  /** Mintlify writes its own word before the title of an Expandable: "Show Navigation". */
  private addExpandableTitle(children: readonly AnyNode[]): void {
    this.writer.flush();
    this.writer.add(visibleText(children).replace(/^\s*(?:show|hide)\s+/i, ""));
    this.writer.flush();
  }

  private addImage({ attribs }: Element): void {
    const name = attribs.src ? imageName(attribs.src) : undefined;
    if (!name) return;
    if (attribs["data-component-item"] === "icon") this.icons.add(name.key);
    else this.images.set(name.key, name.label);
  }
}

/** A tab, or the line that opens an accordion. Its text is a title of the author. */
function isOpenerButton({ name, attribs }: Element): boolean {
  return name === "button" && (attribs.role === "tab" || (attribs["aria-expanded"] !== undefined && attribs["aria-haspopup"] === undefined));
}

/** Mintlify opens a list of fields with its own words: "Hide properties (options)". */
function withoutToggleWord(children: readonly AnyNode[]): AnyNode[] {
  return children.filter((node) => node.type !== "text" || !/^\s*(?:show|hide) [a-z ]+$/i.test(node.data));
}

function isSilent({ name, attribs }: Element): boolean {
  return (
    SILENT_TAGS.has(name) ||
    attribs["aria-hidden"] === "true" ||
    attribs.role === "status" ||
    attribs.id === "page-context-menu" ||
    attribs.id === "pagination" ||
    SILENT_LAYOUT.has(attribs["data-layout-item"] ?? "") ||
    /(?:^|\s)eyebrow(?:\s|$)/.test(attribs.class ?? "")
  );
}

/** The type, the place and "required" of an API field stand next to each other without a space. */
function isFieldLabel({ attribs, parent }: Element): boolean {
  return attribs["data-component-item"] === "badge" && parent !== null && isElement(parent) && parent.attribs["data-component-item"] === "field-header";
}

/** GitBook draws a link to a site that it cannot embed as a card, with the logo and the title of that site. */
function isEmbedCard({ children }: Element): boolean {
  const first = children.find(isElement);
  return first?.name === "img" && first.attribs.alt === "Logo";
}

/** Cloudflare hides each email address: the first byte is the key of the others. */
function decodeEmail(hex: string): string {
  const [key = 0, ...bytes] = (hex.match(/../g) ?? []).map((byte) => Number.parseInt(byte, 16));
  return new TextDecoder().decode(Uint8Array.from(bytes, (byte) => byte ^ key));
}

function visibleText(nodes: readonly AnyNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === "text") return node.data;
      if (!isElement(node) || isSilent(node)) return "";
      return node.attribs["data-cfemail"] ? decodeEmail(node.attribs["data-cfemail"]) : visibleText(node.children);
    })
    .join("");
}

/** All text of the page, and all text in its scripts and templates, which no visitor sees. */
function textOf(nodes: readonly AnyNode[]): { visible: string; hidden: string } {
  const visible: string[] = [];
  const hidden: string[] = [];
  const stack = nodes.map((node) => ({ node, isHidden: false })).reverse();
  for (let entry = stack.pop(); entry; entry = stack.pop()) {
    const { node } = entry;
    if (node.type === "text") {
      (entry.isHidden ? hidden : visible).push(node.data);
      continue;
    }
    if (!isElement(node) || node.name === "style") continue;
    const isHidden = entry.isHidden || node.name === "script" || node.name === "template";
    if (node.attribs["data-cfemail"]) visible.push(decodeEmail(node.attribs["data-cfemail"]));
    for (let index = node.children.length - 1; index >= 0; index--) stack.push({ node: node.children[index]!, isHidden });
  }
  return { visible: visible.join(""), hidden: hidden.join("") };
}

function isElement(node: AnyNode): node is Element {
  return node.type === "tag" || node.type === "script" || node.type === "style";
}
