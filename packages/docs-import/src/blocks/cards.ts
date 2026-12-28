import { component, lineText, type MdNode } from "../markdown/nodes";
import { toFlow } from "../markdown/normalize";
import type { PageConverter } from "./page-converter";

const MAX_DESCRIPTION = 300;

export interface CardParts {
  title: string;
  href?: string | undefined;
  /** The name of a Doxa icon. */
  icon?: string | undefined;
  /** The address of a picture that stands in the place of the icon. */
  iconImage?: string | undefined;
  image?: string | undefined;
  /** The converted body of the card. */
  body?: MdNode[];
  /** Called when a linked card holds a link of its own, which it cannot keep. */
  onInnerLink?: () => void;
}

/**
 * A Doxa card. A short plain text becomes the description. Text with a mark,
 * such as bold or code, stays as the body, because a description has no marks.
 * The picture card of the renderer draws no description at all.
 */
export function card({ title, href, icon, iconImage, image, body = [], onInnerLink }: CardParts): MdNode {
  if (href && body.some(hasLink)) onInnerLink?.();
  const flow = toFlow(href ? body.flatMap(withoutLinks) : body);
  const isText = flow.length <= 1 && flow.every((node) => node.type === "paragraph" && node.children!.every((child) => child.type === "text"));
  const description = isText ? flow.map(lineText).join(" ") : "";
  const useDescription = isText && !image && description.length <= MAX_DESCRIPTION;
  return component(
    "Card",
    {
      title: title || undefined,
      description: useDescription && description ? description : undefined,
      href,
      external: href && /^https?:/i.test(href) ? true : undefined,
      icon,
      iconImage,
      image,
      variant: image ? "image" : undefined,
    },
    useDescription ? [] : flow,
  );
}

/** The icon of a card is a name, or the address of a picture. */
export function cardIcon(value: unknown, page: PageConverter): { icon?: string | undefined; iconImage?: string | undefined } {
  if (typeof value === "string" && /\/|\.(?:svg|png|jpe?g|gif|webp)$/i.test(value)) return { iconImage: page.resolveImage(value) };
  return { icon: page.icon(value) };
}

/** `columns` is 1 to 4. Without it, Doxa decides by the width of the screen. */
export function cardGrid(cards: MdNode[], columns?: number): MdNode[] {
  if (cards.length === 0) return [];
  return [component("CardGrid", { columns: columns === undefined ? undefined : String(columns) }, cards)];
}

function hasLink(node: MdNode): boolean {
  return node.type === "link" || (node.children ?? []).some(hasLink);
}

/** The whole card is a link, and a link in a link is not valid HTML: the words stay. */
function withoutLinks(node: MdNode): MdNode[] {
  if (node.type === "link") return (node.children ?? []).flatMap(withoutLinks);
  return [node.children ? { ...node, children: node.children.flatMap(withoutLinks) } : node];
}
