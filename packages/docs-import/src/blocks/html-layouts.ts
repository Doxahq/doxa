import { component, paragraph, plainText, stringProp, text, type MdNode } from "../markdown/nodes";
import { card, cardGrid } from "./cards";
import type { PageConverter } from "./page-converter";
import { classNames, readAlign, readImageOptions } from "./styles";

/**
 * The layouts that authors draw with HTML and utility classes on a Mintlify
 * page, such as one with `mode: custom`: a centered top and a grid of cards
 * with a picture. Doxa has components for both, so the page keeps its layout
 * in the Doxa theme. Anything else stays with the plain element rules.
 */

/** The tags that a card or a top can hold. Any other tag keeps the plain rules. */
const LAYOUT_TAGS = new Set(["div", "span", "p", "img", "picture", "source", "br", "strong", "b", "em", "i", "h1", "h2", "h3", "h4", "h5", "h6"]);
const MAX_HERO_PARAGRAPHS = 2;

/** A centered `<div>` with one title and one or two lines of text: a `Hero`. */
export function htmlHero(element: MdNode, page: PageConverter): MdNode[] | null {
  if (readAlign(element.props) !== "center" || !onlyLayoutTags(element)) return null;
  const [title, ...rest] = childElements(element);
  if (!title || !/^h[12]$/.test(title.name ?? "") || rest.length > MAX_HERO_PARAGRAPHS || rest.some((node) => node.name !== "p")) return null;
  const words = childElements(title);
  // The last word in a `<span>` of its own is the accent, as in "Build with <span>Mem0</span>".
  const accentNode = words.length === 1 && words[0]!.name === "span" && isLast(title, words[0]!) ? words[0] : undefined;
  const accent = accentNode ? page.textOf(accentNode.children) : "";
  const heading = page.textOf(inlineChildren(title).filter((node) => node !== accentNode));
  if (words.length > (accentNode ? 1 : 0) || (!heading && !accent)) return null;
  const description = rest.map((node) => page.textOf(node.children)).filter(Boolean).join(" ");
  return [component("Hero", { title: heading || undefined, accent: accent || undefined, description: description || undefined })];
}

/** A grid whose every item is a card with a picture: a `CardGrid` of cover cards. */
export function htmlCardGrid(element: MdNode, page: PageConverter): MdNode[] | null {
  const classes = classNames(element.props);
  if (!classes.includes("grid")) return null;
  const items = childElements(element);
  if (items.length === 0 || items.length !== inlineChildren(element).filter(isContent).length) return null;
  const cards = items.map((item) => htmlCard(item, page));
  if (cards.some((item) => item === null)) return null;
  return cardGrid(cards as MdNode[], gridColumns(classes));
}

/**
 * A link or a box that holds pictures, one heading and some text. Two
 * pictures are the light and the dark one, as Mintlify pages show them.
 */
export function htmlCard(element: MdNode, page: PageConverter): MdNode | null {
  if ((element.name !== "a" && element.name !== "div") || !onlyLayoutTags(element)) return null;
  const parts = descendants(element);
  const headings = parts.filter((node) => /^h[1-6]$/.test(node.name ?? ""));
  const pictures = parts.filter((node) => node.name === "img" && stringProp(node.props, "src"));
  if (headings.length !== 1 || pictures.length === 0 || pictures.length > 2) return null;
  const light = pictures.find((node) => readImageOptions(node.props).theme !== "dark") ?? pictures[0]!;
  const dark = pictures.find((node) => node !== light && readImageOptions(node.props).theme === "dark");
  const image = page.resolveImage(stringProp(light.props, "src")!);
  const imageDark = dark ? page.resolveImage(stringProp(dark.props, "src")!) : undefined;
  const description = parts
    .filter((node) => node.name === "p")
    .map((node) => page.textOf(node.children))
    .filter(Boolean)
    .join(" ");
  return card({
    title: page.textOf(headings[0]!.children),
    href: element.name === "a" ? page.resolveHref(stringProp(element.props, "href")) : undefined,
    image,
    imageDark: imageDark !== image ? imageDark : undefined,
    variant: "cover",
    body: description ? [paragraph([text(description)])] : [],
  });
}

/** The most columns that the classes give, from 1 to 4. Undefined without a number. */
function gridColumns(classes: readonly string[]): number | undefined {
  const counts = classes.flatMap((name) => {
    const match = /^(?:[a-z0-9]+:)?grid-cols-(\d+)$/.exec(name);
    return match ? [Number(match[1])] : [];
  });
  return counts.length > 0 ? Math.min(4, Math.max(1, ...counts)) : undefined;
}

function onlyLayoutTags(element: MdNode): boolean {
  return descendants(element).every((node) => !node.name || LAYOUT_TAGS.has(node.name));
}

/** The elements below a node, at any depth, but not inside another link. */
function descendants(node: MdNode): MdNode[] {
  return (node.children ?? []).flatMap((child) => [
    ...(child.name ? [child] : []),
    ...(child.name === "a" ? [] : descendants(child)),
  ]);
}

/** The elements right below a node. A paragraph that MDX puts around them does not count. */
function childElements(node: MdNode): MdNode[] {
  return (node.children ?? []).flatMap((child) => (child.name ? [child] : child.type === "paragraph" ? childElements(child) : []));
}

function isContent(node: MdNode): boolean {
  return Boolean(node.name) || plainText(node).trim() !== "";
}

/** True when no text follows the node in its parent. */
function isLast(parent: MdNode, node: MdNode): boolean {
  const children = inlineChildren(parent);
  return children.slice(children.indexOf(node) + 1).every((child) => plainText(child).trim() === "");
}

/** The children of a node, with the paragraph that MDX can put around them taken away. */
function inlineChildren(node: MdNode): MdNode[] {
  return (node.children ?? []).flatMap((child) => (child.type === "paragraph" ? (child.children ?? []) : [child]));
}
