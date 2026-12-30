import { resolveEmbedUrl } from "@doxahq/mdx-runtime";

import { component, inlineComponent, isPhrasing, lineText, plainText, stringProp, text, type MdNode } from "../markdown/nodes";
import { convertCode } from "./code";
import { lonePictures, mapImageOptions, withImageDefaults, type ElementConverter } from "./page-converter";
import { readAlign, readImageOptions, readStyle, readTextLook, withTextLook } from "./styles";
import { convertHtmlTable, withCaption } from "./tables";
import { htmlCardGrid, htmlHero } from "./html-layouts";

/** The tag says nothing that Doxa can show: its content stays. */
const unwrapInline: ElementConverter = (element, page) => page.convert(element.children);

/** The tag is a block of its own, so its text must not join the text around it. */
const unwrapBlock: ElementConverter = (element, page) => {
  const flow = page.convertFlow(element.children);
  const align = readAlign(element.props) ?? (element.name === "center" ? "center" : undefined);
  if (!align) return flow;
  // On the left is where Doxa puts an image by itself.
  if (align === "left") return mapImageOptions(flow, ({ align: _middle, ...options }) => options);
  if (flow.some((node) => node.type === "paragraph" && lineText(withoutImages(node)))) {
    page.check(`text on the ${align === "center" ? "center" : "right"}`, "Doxa starts each line of text on the left.");
  }
  return mapImageOptions(flow, (options) => ({ ...options, align }));
};

/** A box that can draw a layout of its own: a centered top, or a grid of cards. */
const layoutBlock: ElementConverter = (element, page) => htmlHero(element, page) ?? htmlCardGrid(element, page) ?? unwrapBlock(element, page);

function withoutImages(node: MdNode): MdNode {
  return { ...node, children: (node.children ?? []).filter((child) => child.type !== "image") };
}

const drop: ElementConverter = () => [];

/** Code of the page itself. Doxa does not run it, and a reader sees its effect only. */
function leftOut(message: string): ElementConverter {
  return (element, page) => {
    page.check(`<${element.name}>`, message);
    return [];
  };
}

/** Text that only its look sets apart. */
const styledText: ElementConverter = (element, page) => {
  const look = readTextLook(element.props);
  const isUnderlined = element.name === "u" || element.name === "ins";
  const isMarked = element.name === "mark" && !look.color && !look.background;
  return withTextLook(page.convert(element.children), {
    ...look,
    ...(isUnderlined ? { underline: true } : {}),
    ...(isMarked ? { background: "yellow" } : {}),
  });
};

const span: ElementConverter = (element, page) => {
  const style = readStyle(element.props);
  const children = styledText(element, page);
  const isBold = /^(?:bold|[6-9]00)$/.test(style.get("font-weight") ?? "");
  return isBold && children.length > 0 && children.every(isPhrasing) ? [{ type: "strong", children }] : children;
};

function mark(type: "strong" | "emphasis" | "delete"): ElementConverter {
  return (element, page) => {
    const children = page.convert(element.children);
    if (!children.every(isPhrasing)) return children;
    return children.length > 0 ? [{ type, children }] : [];
  };
}

function heading(depth: number): ElementConverter {
  return (element, page) => {
    const children = page.convertLine(element.children);
    return children.length > 0 ? [{ type: "heading", depth: Math.max(2, depth), children }] : [];
  };
}

const inlineCode: ElementConverter = (element) => {
  const value = plainText(element.children ?? []).replace(/\s*\n\s*/g, " ");
  return value.trim() ? [{ type: "inlineCode", value }] : [];
};

const image: ElementConverter = (element, page) => {
  const url = stringProp(element.props, "src");
  return url ? page.convertImage(url, stringProp(element.props, "alt") ?? "", undefined, readImageOptions(element.props)) : [];
};

/** A `<picture>` can name another file for the dark mode. */
const picture: ElementConverter = (element, page) => {
  const parts = (element.children ?? []).flatMap(function find(node): MdNode[] {
    return node.name === "img" || node.name === "source" || node.type === "image" ? [node] : (node.children ?? []).flatMap(find);
  });
  const images = page.convert(parts.filter((node) => node.name !== "source"));
  const dark = parts.find((node) => node.name === "source" && /prefers-color-scheme:\s*dark/.test(stringProp(node.props, "media") ?? ""));
  const darkUrl = sourceUrl(stringProp(dark?.props, "srcset") ?? stringProp(dark?.props, "srcSet"));
  const img = parts.find((node) => node.name === "img");
  if (!darkUrl || !img || darkUrl === stringProp(img.props, "src")) return images;
  const darkImages = page.convertImage(darkUrl, stringProp(img.props, "alt") ?? "", undefined, { ...readImageOptions(img.props), theme: "dark" });
  return darkImages[0]?.type === "image" ? [...withImageDefaults(images, { theme: "light" }), ...darkImages] : images;
};

/** The first address of a `srcset`. A file name can hold spaces, so only a size at its end is cut. */
function sourceUrl(srcset: string | undefined): string | undefined {
  const first = srcset?.split(/,\s+/)[0]?.trim().replace(/\s+[\d.]+[wx]$/, "");
  return first || undefined;
}

const figure: ElementConverter = (element, page) => {
  const captions = childElements(element, "figcaption");
  const caption = captions.flatMap((node) => page.convertLine(node.children));
  // GitBook puts a picture that is smaller than the text in the middle.
  // A picture in a figure shows only the caption of the figure.
  const content = withoutElements(element, "figcaption").flatMap((node) => (lonePictures(node).length > 0 ? node.children! : [node]));
  const body = withImageDefaults(page.convertFlow(content), { align: "center" });
  return withCaption(body, caption);
};

const anchor: ElementConverter = (element, page) => {
  const href = stringProp(element.props, "href");
  const children = page.convert(element.children);
  if (!href) return children;
  // `<a href="#x" id="x"></a>` only names a place on the page.
  if (children.length === 0 && (stringProp(element.props, "id") || href.startsWith("#"))) return [];
  if (!children.every(isPhrasing)) {
    const isPicture = children.every((node) => node.type === "paragraph" && node.children!.every((child) => child.type === "image"));
    if (!isPicture) return children;
  }
  return page.convertLink(href, element.children);
};

const details: ElementConverter = (element, page) => {
  const [summary] = childElements(element, "summary");
  return accordion(summary ? page.textOf(summary.children) : "", page.convertFlow(withoutElements(element, "summary")), Object.hasOwn(element.props ?? {}, "open"));
};

export function accordion(title: string, children: MdNode[], isOpen = false, icon?: string): MdNode[] {
  if (children.length === 0 && !title) return [];
  // A browser also writes "Details" for a `<details>` without a title.
  return [component("Accordion", { title: title || "Details", icon, defaultOpen: isOpen || undefined }, children)];
}

const list: (ordered: boolean) => ElementConverter = (ordered) => (element, page) => {
  const items: MdNode[] = [];
  const before: MdNode[] = [];
  // Text and pictures between two items belong to the item before them, as in a browser.
  for (const child of listChildren(element)) {
    if (child.name === "li") items.push({ type: "listItem", spread: false, children: page.convertFlow(child.children) });
    else (items.at(-1)?.children ?? before).push(...page.convertFlow([child]));
  }
  if (items.length === 0) return before;
  return [...before, { type: "list", ordered, start: ordered ? Number(stringProp(element.props, "start") ?? 1) || 1 : null, spread: false, children: items }];
};

/** The children of a list. The MDX parser can put items in a paragraph. */
function listChildren(element: MdNode): MdNode[] {
  return (element.children ?? []).flatMap((child) => (child.type === "paragraph" && childElements(child, "li").length > 0 ? listChildren(child) : [child]));
}

const definitionList: ElementConverter = (element, page) =>
  (element.children ?? []).flatMap((node) => {
    if (node.name !== "dt") return page.convertFlow(node.name === "dd" ? node.children : [node]);
    const term = page.convertLine(node.children);
    return term.length > 0 ? [{ type: "paragraph", children: [{ type: "strong", children: term }] }] : [];
  });

const preformatted: ElementConverter = (element) => {
  const code = childElements(element, "code")[0];
  const classes = [stringProp(element.props, "class"), stringProp(element.props, "className"), stringProp(code?.props, "class"), stringProp(code?.props, "className")].join(" ");
  const lang = /\b(?:language|lang)-([\w+#-]+)/.exec(classes)?.[1] ?? null;
  const value = plainText(element.children ?? []).replace(/^\n+|\s+$/g, "");
  return value ? convertCode({ type: "code", lang, value }) : [];
};

const iframe: ElementConverter = (element, page) => {
  const url = stringProp(element.props, "src");
  return url ? page.embed(url.startsWith("//") ? `https:${url}` : url, stringProp(element.props, "title") ?? "") : [];
};

const media: ElementConverter = (element, page) => {
  const url = stringProp(element.props, "src") ?? childElements(element, "source").map((node) => stringProp(node.props, "src")).find(Boolean);
  if (!url) return [];
  if (/^https?:/i.test(url)) return page.embed(url, resolveEmbedUrl(url) ? "" : element.name === "audio" ? "Listen to the audio" : "Watch the video");
  page.check(`<${element.name}>`, "The import does not copy video and audio files. Host the file and add a link to it.");
  return [];
};

const SUPERSCRIPT: Readonly<Record<string, string>> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", n: "ⁿ", "(": "⁽", ")": "⁾",
};
const SUBSCRIPT: Readonly<Record<string, string>> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "(": "₍", ")": "₎",
};

function shifted(letters: Readonly<Record<string, string>>): ElementConverter {
  return (element, page) => {
    const children = page.convert(element.children);
    const value = lineText(children);
    const mapped = [...value].map((char) => letters[char]);
    return mapped.length > 0 && mapped.every(Boolean) ? [text(mapped.join(""))] : children;
  };
}

const quote: ElementConverter = (element, page) => {
  const children = page.convertFlow(element.children);
  return children.length > 0 ? [{ type: "blockquote", children }] : [];
};

const FONT_AWESOME_STYLE = /^fa-(?:solid|regular|brands|light|thin|duotone|sharp|classic|fw|lg|\d?x[sl]?|sm)$/;

/** An icon font tag, such as `<i class="fa-star">`, holds only the name of its icon. */
const italic: ElementConverter = (element, page) => {
  const classes = (stringProp(element.props, "class") ?? stringProp(element.props, "className") ?? "").split(/\s+/);
  const name = classes.find((entry) => entry.startsWith("fa-") && !FONT_AWESOME_STYLE.test(entry));
  if (!name) return mark("emphasis")(element, page);
  const icon = page.icon(name.slice(3));
  return icon ? [inlineComponent("Icon", { icon })] : [];
};

function childElements(element: MdNode, name: string): MdNode[] {
  return (element.children ?? []).flatMap((child) => {
    if (child.type === "element" && child.name === name) return [child];
    return child.type === "paragraph" ? childElements(child, name) : [];
  });
}

function withoutElements(element: MdNode, name: string): MdNode[] {
  return (element.children ?? []).flatMap((child) => {
    if (child.type === "element" && child.name === name) return [];
    if (child.type !== "paragraph" || childElements(child, name).length === 0) return [child];
    const children = withoutElements(child, name);
    return children.length > 0 ? [{ ...child, children }] : [];
  });
}

export const htmlElements: ReadonlyMap<string, ElementConverter> = new Map<string, ElementConverter>([
  ["a", anchor],
  ["img", image],
  ["picture", picture],
  ["figure", figure],
  ["figcaption", unwrapBlock],
  ["br", () => [{ type: "break" }]],
  ["hr", () => [{ type: "thematicBreak" }]],
  ["b", mark("strong")],
  ["strong", mark("strong")],
  ["em", mark("emphasis")],
  ["i", italic],
  ["cite", mark("emphasis")],
  ["var", mark("emphasis")],
  ["s", mark("delete")],
  ["strike", mark("delete")],
  ["del", mark("delete")],
  ["code", inlineCode],
  ["kbd", inlineCode],
  ["samp", inlineCode],
  ["tt", inlineCode],
  ["pre", preformatted],
  ["sup", shifted(SUPERSCRIPT)],
  ["sub", shifted(SUBSCRIPT)],
  ["ul", list(false)],
  ["ol", list(true)],
  ["dl", definitionList],
  ["li", unwrapBlock],
  ["table", convertHtmlTable],
  ["blockquote", quote],
  ["details", details],
  ["summary", unwrapBlock],
  ["iframe", iframe],
  ["video", media],
  ["audio", media],
  ["script", leftOut("Doxa pages cannot run a script, so it was left out.")],
  ["style", leftOut("Doxa does not use the CSS of a page, so it was left out.")],
  ["svg", leftOut("Doxa cannot draw an SVG that stands in the text. Save it as a file and add it as an image.")],
  ["source", drop],
  ["wbr", drop],
  ["col", drop],
  ["colgroup", drop],
  ...([1, 2, 3, 4, 5, 6] as const).map((depth): [string, ElementConverter] => [`h${depth}`, heading(depth)]),
  ...["div", "section", "header"].map((name): [string, ElementConverter] => [name, layoutBlock]),
  ...["p", "center", "article", "aside", "footer", "main", "nav", "dt", "dd", "caption", "tr", "thead", "tbody", "tfoot"].map(
    (name): [string, ElementConverter] => [name, unwrapBlock],
  ),
  ["span", span],
  ...["mark", "u", "ins", "font"].map((name): [string, ElementConverter] => [name, styledText]),
  ...["small", "big", "abbr", "q", "nobr", "button", "td", "th"].map(
    (name): [string, ElementConverter] => [name, unwrapInline],
  ),
]);
