/**
 * One node type for the whole conversion. It has the shape of mdast, plus
 * `element`: an HTML tag, a JSX component or a GitBook `{% block %}` of the
 * source, before the block converters turn it into Markdown or a Doxa
 * component. A node of type `html` is finished MDX that is written as it is.
 */
export interface MdNode {
  type: string;
  children?: MdNode[];
  value?: string;
  /** `element` and JSX nodes. A GitBook block has the prefix `gb:`. */
  name?: string;
  props?: Props;
  attributes?: { type: "mdxJsxAttribute"; name: string; value: string | null }[];
  url?: string;
  title?: string | null;
  alt?: string | null;
  depth?: number;
  lang?: string | null;
  meta?: string | null;
  ordered?: boolean | null;
  start?: number | null;
  spread?: boolean | null;
  checked?: boolean | null;
  align?: ("left" | "right" | "center" | null)[] | null;
  identifier?: string;
  /** Where the node starts and ends in the parsed text. */
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/** `true` is a prop without a value. `CodeValue` is JavaScript that the converter does not run. */
export type PropValue = string | number | boolean | CodeValue;
export type Props = Record<string, PropValue>;

export interface CodeValue {
  code: string;
}

const PHRASING = new Set([
  "text", "emphasis", "strong", "delete", "inlineCode", "break", "link", "image", "mdxJsxTextElement", "inlineHtml",
]);

export function isPhrasing(node: MdNode): boolean {
  return PHRASING.has(node.type);
}

export function text(value: string): MdNode {
  return { type: "text", value };
}

export function paragraph(children: MdNode[]): MdNode {
  return { type: "paragraph", children };
}

export function strong(value: string): MdNode {
  return { type: "strong", children: [text(value)] };
}

export function link(url: string, children: MdNode[]): MdNode {
  return { type: "link", url, title: null, children };
}

/** A block-level Doxa component. A prop with the value `true` is written without a value. */
export function component(
  name: string,
  props: Readonly<Record<string, string | true | undefined>>,
  children: MdNode[] = [],
): MdNode {
  return {
    type: "mdxJsxFlowElement",
    name,
    attributes: Object.entries(props).flatMap(([key, value]) =>
      value === undefined ? [] : [{ type: "mdxJsxAttribute" as const, name: key, value: value === true ? null : value }],
    ),
    children,
  };
}

/** A Doxa component in a line of text. */
export function inlineComponent(name: string, props: Readonly<Record<string, string | true | undefined>>, children: MdNode[] = []): MdNode {
  return { ...component(name, props, children), type: "mdxJsxTextElement" };
}

export function isComponent(node: MdNode | undefined, name: string): boolean {
  return node?.type === "mdxJsxFlowElement" && node.name === name;
}

/** The text of a node and everything in it, for titles and labels. */
export function plainText(node: MdNode | readonly MdNode[]): string {
  if (Array.isArray(node)) return (node as readonly MdNode[]).map(plainText).join("");
  const single = node as MdNode;
  if (single.type === "break") return " ";
  if (single.type === "image") return single.alt ?? "";
  if (single.value !== undefined && single.type !== "html") return single.value;
  const separator = single.children?.some((child) => !isPhrasing(child) && child.type !== "element") ? " " : "";
  return (single.children ?? []).map(plainText).join(separator);
}

/** `plainText` on one line. */
export function lineText(nodes: MdNode | readonly MdNode[]): string {
  return plainText(nodes).replace(/\s+/g, " ").trim();
}

export function stringProp(props: Props | undefined, name: string): string | undefined {
  const value = props && Object.hasOwn(props, name) ? props[name] : undefined;
  if (typeof value === "number") return String(value);
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** The texts of a prop such as `tags={["New", "API"]}`. One text is a list of one. */
export function stringListProp(props: Props | undefined, name: string): string[] {
  const value = props && Object.hasOwn(props, name) ? props[name] : undefined;
  if (typeof value !== "object") return [stringProp(props, name) ?? ""].filter(Boolean);
  return [...value.code.slice(0, 2_000).matchAll(/"([^"]*)"|'([^']*)'|`([^`$]*)`/g)].map((match) => (match[1] ?? match[2] ?? match[3] ?? "").trim()).filter(Boolean);
}

export function booleanProp(props: Props | undefined, name: string): boolean {
  const value = props && Object.hasOwn(props, name) ? props[name] : undefined;
  return value === true || value === "" || value === "true";
}
