import { parseRuntimeMdx, type RuntimeMdxNode } from "@doxahq/mdx-runtime";
import { BlockWriter, imageName, squash, squashCode, type PageFacts, type PageLink } from "./page-facts";
import { linkTarget, type SiteAddress } from "./site-address";

const INLINE: ReadonlySet<string> = new Set(["a", "Badge", "br", "code", "del", "em", "Icon", "img", "input", "span", "strong", "TextStyle", "Tooltip"]);
/** GitBook cuts a longer description. */
const MAX_DESCRIPTION = 180;
/** Props that a component draws as text of its own. */
const TITLE_PROPS = ["title", "label", "name", "description", "caption", "alt", "detail", "path"] as const;
/** Props that Doxa draws in words that the source does not have. They only prevent a false "missing". */
const DETAIL_PROPS = ["type", "location", "default", "example", "enum", "method", "baseUrl", "tip", "content", "cta", "fileName", "raw"] as const;

/**
 * Reads a page as the Doxa renderer draws it. `page` is the live address of
 * the page, because both sites have the same paths. Throws when the page is
 * not valid.
 */
export function readDoxaPage(source: string, page: { url: string; site: SiteAddress }): PageFacts {
  const { frontmatter, nodes } = parseRuntimeMdx(source);
  const reader = new DoxaPageReader(page);
  if (frontmatter.title) reader.writer.addBlock(frontmatter.title);
  if (frontmatter.description) {
    reader.writer.addBlock(frontmatter.description.slice(0, MAX_DESCRIPTION));
    reader.writer.addDetail(frontmatter.description);
  }
  reader.readAll(nodes);
  reader.writer.flush();
  const { writer, code, links, images, icons, media, isEndpoint } = reader;
  return {
    blocks: writer.blocks,
    code,
    links,
    images,
    icons,
    media,
    isEndpoint,
    hidden: "",
    text: squash(writer.stream.join("")),
    codeText: code.map(squashCode).join("\n"),
  };
}

class DoxaPageReader {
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

  readAll(nodes: readonly RuntimeMdxNode[]): void {
    for (const node of nodes) this.read(node);
  }

  private read(node: RuntimeMdxNode): void {
    if (node.type === "text") return this.writer.add(node.value);
    const { name, props = {}, children = [] } = node;
    const prop = (key: string): string => (typeof props[key] === "string" ? props[key] : "");

    if (name === "pre") {
      this.writer.flush();
      this.code.push(prop("raw"));
      this.addTitles(prop);
      return;
    }
    if (name === "Mermaid") return this.writer.addDetail(Object.values(props).join(" "));
    if (name === "Hero") {
      // The accent ends the title: the live page draws them in one heading.
      this.writer.flush();
      this.writer.addBlock([prop("title"), prop("accent")].filter(Boolean).join(" "));
      if (prop("description")) this.writer.addBlock(prop("description"));
      return;
    }
    if (name === "ApiEndpoint") this.isEndpoint = true;
    if (name === "Embed") this.media.push(prop("url") || prop("src"));
    if (name === "img") this.addImage(prop("src"));
    this.addImage(prop("image"));
    this.addImage(prop("imageDark"));
    const icon = imageName(prop("iconImage"));
    if (icon) this.icons.add(icon.key);

    const href = prop("href");
    // An embed that Doxa cannot draw is a link with the name of the site.
    if (name === "Card" && href && prop("title") === hostOf(href)) return void this.media.push(href);
    if (href) this.links.push({ text: prop("title") || plainText(children), target: linkTarget(this.liveHref(href), this.page) });

    if (INLINE.has(name)) {
      if (name === "br") this.writer.add(" ");
      this.readAll(children);
      return this.addHiddenText(prop("tip") + prop("content"));
    }
    this.writer.flush();
    this.addTitles(prop);
    if (props.required === true) this.writer.addDetail("required");
    this.readAll(children);
    this.writer.flush(/^h[1-6]$/.test(name));
  }

  /** A path on the new site as the address on the live site. */
  private liveHref(href: string): string {
    return href.startsWith("/") && !href.startsWith("//") ? `${this.page.site.basePath}${href}` : href;
  }

  private addTitles(prop: (key: string) => string): void {
    for (const key of TITLE_PROPS) if (prop(key)) this.writer.addBlock(prop(key));
    for (const key of DETAIL_PROPS) if (prop(key)) this.writer.addDetail(prop(key));
  }

  /** The text of a tooltip must not end the sentence around it. */
  private addHiddenText(text: string): void {
    if (text) this.writer.stream.push(text);
  }

  private addImage(url: string): void {
    const name = url ? imageName(url) : undefined;
    if (name) this.images.set(name.key, name.label);
  }
}

function hostOf(href: string): string | undefined {
  return /^https?:\/\/(?:www\.)?([^/?#]+)/.exec(href)?.[1];
}

function plainText(nodes: readonly RuntimeMdxNode[]): string {
  return nodes.map((node) => (node.type === "text" ? node.value : plainText(node.children ?? []))).join("").replace(/\s+/g, " ").trim();
}
