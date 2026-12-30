import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import { unified } from "unified";

import { readExpression } from "./markdown/tags";

/** An icon is small. A larger drawing is not copied. */
const MAX_SVG_LENGTH = 64 * 1024;
const MAX_DEPTH = 24;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const TAG_NAME = /^[A-Za-z][\w:-]*$/;
const ATTRIBUTE_NAME = /^[A-Za-z_][\w:.-]*$/;
/** Parts that a picture never needs. The import cleans every SVG again before it stores one. */
const DROPPED_TAGS = new Set(["script", "foreignobject", "iframe", "style"]);
const DROPPED_ATTRIBUTES = new Set(["style", "key", "ref", "dangerouslySetInnerHTML"]);

/** JSX names whose SVG name differs. The other SVG names, such as `viewBox`, are camelCase in SVG too. */
const RENAMED: Readonly<Record<string, string>> = {
  className: "class",
  htmlFor: "for",
  xlinkHref: "xlink:href",
  xlinkTitle: "xlink:title",
  xmlnsXlink: "xmlns:xlink",
  xmlSpace: "xml:space",
  xmlLang: "xml:lang",
};

/** The presentation attributes, which JSX writes in camelCase and SVG with hyphens: `strokeWidth` → `stroke-width`. */
const HYPHENATED = new Set([
  "alignmentBaseline", "baselineShift", "clipPath", "clipRule", "colorInterpolation", "colorInterpolationFilters",
  "colorProfile", "colorRendering", "dominantBaseline", "enableBackground", "fillOpacity", "fillRule", "floodColor",
  "floodOpacity", "fontFamily", "fontSize", "fontSizeAdjust", "fontStretch", "fontStyle", "fontVariant", "fontWeight",
  "glyphOrientationHorizontal", "glyphOrientationVertical", "imageRendering", "letterSpacing", "lightingColor",
  "markerEnd", "markerMid", "markerStart", "overlinePosition", "overlineThickness", "paintOrder", "pointerEvents",
  "shapeRendering", "stopColor", "stopOpacity", "strikethroughPosition", "strikethroughThickness", "strokeDasharray",
  "strokeDashoffset", "strokeLinecap", "strokeLinejoin", "strokeMiterlimit", "strokeOpacity", "strokeWidth",
  "textAnchor", "textDecoration", "textRendering", "transformOrigin", "underlinePosition", "underlineThickness",
  "unicodeBidi", "vectorEffect", "wordSpacing", "writingMode",
]);

const parser = unified().use(remarkParse).use(remarkMdx);

interface JsxNode {
  type: string;
  name?: string | null;
  value?: unknown;
  attributes?: { type: string; name?: string; value?: unknown }[];
  children?: JsxNode[];
}

/**
 * The SVG file of an icon that the author drew in the page, as JSX:
 * `icon={<svg viewBox="0 0 24 24"><path strokeWidth={2} d="…" /></svg>}`.
 * Only tags, literal props and text are kept. Null when the code is not one
 * `<svg>` element, or when the drawing is too large.
 */
export function svgFromJsx(code: string): string | null {
  const source = code.trim();
  if (!/^<svg[\s>/]/i.test(source) || source.length > MAX_SVG_LENGTH) return null;
  let root: JsxNode;
  try {
    root = parser.parse(source) as JsxNode;
  } catch {
    return null;
  }
  const svg = onlyElement(root);
  if (!svg || svg.name !== "svg") return null;
  const markup = elementMarkup(svg, 0, true);
  return markup !== null && markup.length <= MAX_SVG_LENGTH ? markup : null;
}

/** The one element of the parsed code. The parser can put an element that is in a line into a paragraph. */
function onlyElement(root: JsxNode): JsxNode | null {
  const children = (root.children ?? []).filter((child) => !isBlank(child));
  if (children.length !== 1) return null;
  const [child] = children;
  if (child!.type === "paragraph") return onlyElement(child!);
  return isElement(child!) ? child! : null;
}

function elementMarkup(node: JsxNode, depth: number, isRoot = false): string | null {
  const name = node.name ?? "";
  if (depth > MAX_DEPTH || !TAG_NAME.test(name)) return null;
  if (DROPPED_TAGS.has(name.toLowerCase())) return "";
  const attributes: string[] = [];
  for (const attribute of node.attributes ?? []) {
    // `{...props}` is code.
    if (attribute.type !== "mdxJsxAttribute" || !attribute.name) return null;
    const value = attributeValue(attribute.value);
    const svgName = svgAttributeName(attribute.name);
    if (value === null || svgName === null) continue;
    attributes.push(`${svgName}="${escapeXml(value)}"`);
  }
  if (isRoot && !(node.attributes ?? []).some((attribute) => attribute.name === "xmlns")) attributes.unshift(`xmlns="${SVG_NAMESPACE}"`);
  let children = "";
  for (const child of node.children ?? []) {
    const markup = childMarkup(child, depth + 1);
    if (markup === null) return null;
    children += markup;
  }
  const open = [name, ...attributes].join(" ");
  return children ? `<${open}>${children}</${name}>` : `<${open}/>`;
}

function childMarkup(node: JsxNode, depth: number): string | null {
  if (isElement(node)) return elementMarkup(node, depth);
  if (node.type === "paragraph") {
    let markup = "";
    for (const child of node.children ?? []) {
      const part = childMarkup(child, depth);
      if (part === null) return null;
      markup += part;
    }
    return markup;
  }
  if (node.type === "text") return escapeXml(String(node.value ?? "").replace(/\s+/g, " ").trim());
  if (node.type === "mdxFlowExpression" || node.type === "mdxTextExpression") {
    const value = readExpression(String(node.value ?? ""));
    return typeof value === "string" || typeof value === "number" ? escapeXml(String(value)) : null;
  }
  return null;
}

/** A literal value. Null for a value that the picture can leave out, such as `true` or an object. */
function attributeValue(value: unknown): string | null {
  if (typeof value === "string") return value.replace(/\s+/g, " ");
  if (value && typeof value === "object" && "value" in value) {
    const literal = readExpression(String((value as { value: unknown }).value));
    if (typeof literal === "string") return literal.replace(/\s+/g, " ");
    if (typeof literal === "number") return String(literal);
  }
  return null;
}

function svgAttributeName(name: string): string | null {
  if (!ATTRIBUTE_NAME.test(name) || DROPPED_ATTRIBUTES.has(name) || /^on/i.test(name)) return null;
  if (Object.hasOwn(RENAMED, name)) return RENAMED[name]!;
  if (HYPHENATED.has(name)) return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  return name;
}

function isElement(node: JsxNode): boolean {
  return node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement";
}

function isBlank(node: JsxNode): boolean {
  return node.type === "text" && !String(node.value ?? "").trim();
}

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
