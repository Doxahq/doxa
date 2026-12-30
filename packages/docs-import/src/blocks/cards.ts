import { isIconAddress } from "../icons";
import { svgFromJsx } from "../svg-icon";
import { component, lineText, type CodeValue, type MdNode } from "../markdown/nodes";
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
  /** The picture for the dark mode, when the source has one. */
  imageDark?: string | undefined;
  /** `cover` draws the picture over the title and the description. */
  variant?: "cover" | undefined;
  /** The converted body of the card. */
  body?: MdNode[];
  /** Called when a linked card holds a link of its own, which it cannot keep. */
  onInnerLink?: () => void;
}

/**
 * A Doxa card. A short plain text becomes the description. Text with a mark,
 * such as bold or code, stays as the body, because a description has no marks.
 * The `image` card of the renderer draws no description at all. The `cover`
 * card does.
 */
export function card({ title, href, icon, iconImage, image, imageDark, variant, body = [], onInnerLink }: CardParts): MdNode {
  if (href && body.some(hasLink)) onInnerLink?.();
  const flow = toFlow(href ? body.flatMap(withoutLinks) : body);
  const isText = flow.length <= 1 && flow.every((node) => node.type === "paragraph" && node.children!.every((child) => child.type === "text"));
  const description = isText ? flow.map(lineText).join(" ") : "";
  const isCover = Boolean(image) && variant === "cover";
  const useDescription = isText && (!image || isCover) && description.length <= MAX_DESCRIPTION;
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
      imageDark: image ? imageDark : undefined,
      variant: isCover ? "cover" : image ? "image" : undefined,
    },
    useDescription ? [] : flow,
  );
}

/** The icon of a card is a name, the address of a picture, or an `<svg>` drawing in the page. */
export function cardIcon(value: unknown, page: PageConverter): { icon?: string | undefined; iconImage?: string | undefined } {
  if (typeof value === "string" && isIconAddress(value)) return { iconImage: page.resolveImage(value) };
  if (isCode(value)) {
    const svg = svgFromJsx(value.code);
    if (svg) return { iconImage: page.useDrawing(svg) };
  }
  return { icon: page.icon(value) };
}

function isCode(value: unknown): value is CodeValue {
  return typeof value === "object" && value !== null && typeof (value as CodeValue).code === "string";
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
