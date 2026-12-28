import { component, lineText, plainText, stringProp, type MdNode, type Props } from "../markdown/nodes";
import { toFlow } from "../markdown/normalize";
import { renderOperation } from "../openapi/render";
import { apiParam, groupApiParams, type FieldLocation } from "./api-fields";
import { card } from "./cards";
import { convertCode, tabs } from "./code";
import { boldLine, note, type ElementConverter, type PageConverter } from "./page-converter";

const HINT_TYPES: Readonly<Record<string, "note" | "success" | "warning" | "danger">> = {
  info: "note", success: "success", tip: "success", warning: "warning", danger: "danger", working: "warning",
};

/** The first heading of a hint or a step is its title. */
function takeTitle(flow: MdNode[]): { title?: string; rest: MdNode[] } {
  const [first, ...rest] = flow;
  return first?.type === "heading" ? { title: lineText(first), rest } : { rest: flow };
}

const hint: ElementConverter = (element, page) => {
  const type = HINT_TYPES[stringProp(element.props, "style") ?? stringProp(element.props, "type") ?? "info"] ?? "note";
  const { title, rest } = takeTitle(page.convertFlow(element.children));
  if (rest.length === 0 && !title) return [];
  return [note(type, rest, title)];
};

function childBlocks(element: MdNode, name: string): MdNode[] {
  return (element.children ?? []).filter((child) => child.type === "element" && child.name === name);
}

const tabSet: ElementConverter = (element, page) => {
  const items = childBlocks(element, "gb:tab");
  if (items.length === 0) return page.convertFlow(element.children);
  return [
    ...tabs(items.map((item) => ({ label: stringProp(item.props, "title") ?? "", children: page.convertFlow(item.children) }))),
    ...otherBlocks(element, "gb:tab", page),
  ];
};

/** What an author left between two tabs or steps. */
function otherBlocks(element: MdNode, name: string, page: PageConverter): MdNode[] {
  return page.convertFlow((element.children ?? []).filter((child) => child.name !== name));
}

const stepper: ElementConverter = (element, page) => {
  const items = childBlocks(element, "gb:step");
  if (items.length === 0) return page.convertFlow(element.children);
  const steps = items.map((item) => {
    const { title, rest } = takeTitle(page.convertFlow(item.children));
    return component("StepItem", { title: stringProp(item.props, "title") ?? title }, rest);
  });
  return [component("Step", {}, steps), ...otherBlocks(element, "gb:step", page)];
};

const code: ElementConverter = (element, page) => {
  const title = stringProp(element.props, "title");
  let isFirst = true;
  return (element.children ?? []).flatMap((child) => {
    if (child.type !== "code") return page.convertFlow([child]);
    const converted = convertCode(child, isFirst ? title : undefined);
    isFirst = false;
    return converted;
  });
};

/** A block that links to one page: a card with the title of the page. */
const contentRef: ElementConverter = (element, page) => {
  const url = stringProp(element.props, "url") ?? stringProp(element.props, "page") ?? stringProp(element.props, "src");
  const label = lineText(toFlow(withoutLinkUrls(element.children ?? [])));
  if (!url) return page.convertFlow(element.children);
  const result = page.resolveLink(url);
  if ("problem" in result) return label && !looksLikePath(label) ? page.convertFlow([{ type: "text", value: label }]) : [];
  const title = result.page?.title ?? (label && !looksLikePath(label) ? label : result.url.replace(/^https?:\/\//, ""));
  return [card({ title, href: result.url })];
};

function looksLikePath(label: string): boolean {
  return /\.mdx?(?:#.*)?$|^(?:\.{1,2}\/|https?:|broken-reference)/i.test(label) || (!/\s/.test(label) && label.includes("/"));
}

function withoutLinkUrls(nodes: readonly MdNode[]): MdNode[] {
  return nodes.map((node) => ({ type: "text", value: `${plainText(node)} ` }));
}

const embed: ElementConverter = (element, page) => {
  const url = stringProp(element.props, "url") ?? stringProp(element.props, "src");
  const caption = stringProp(element.props, "caption") ?? page.textOf(element.children);
  return url ? page.embed(url, caption) : page.convertFlow(element.children);
};

const file: ElementConverter = (element, page) => {
  const url = stringProp(element.props, "src") ?? stringProp(element.props, "url");
  const caption = stringProp(element.props, "caption") ?? page.textOf(element.children);
  const name = caption || (url ?? "").replace(/[?#].*$/, "").split("/").at(-1) || "File";
  if (url && /^https?:/i.test(url)) return page.convertFlow([{ type: "link", url, children: [{ type: "text", value: name }] }]);
  if (url && /\.(?:png|jpe?g|gif|webp|svg)$/i.test(url)) return toFlow(page.convertImage(url, name));
  page.check("{% file %}", "The import copies only pages and images. Host this file and add a link to it.");
  return page.convertFlow([{ type: "text", value: name }]);
};

const include: ElementConverter = (element, page) => {
  const path = stringProp(element.props, "src") ?? stringProp(element.props, "file");
  if (!path) return [];
  const found = page.findFile(path);
  if (found) return toFlow(page.include(found));
  page.check("{% include %}", "The included file does not exist in the source.");
  return [];
};

/** An API operation: `src`, `spec` or the link in the block names the spec. */
const operation: ElementConverter = (element, page) => {
  const { props = {} } = element;
  const path = stringProp(props, "path");
  const method = stringProp(props, "method");
  if (!path || !method) {
    page.check(`{% ${element.name!.slice(3)} %}`, "This block shows a whole API spec. Doxa kept only its text.");
    return page.convertFlow(element.children);
  }
  const source = stringProp(props, "src") ?? firstLink(element.children ?? []);
  const reference = { method: method.toUpperCase(), path };
  const spec = source && !/^https?:/i.test(source) ? page.findFile(source) : undefined;
  const found = page.site.specs.find({ ...reference, ...(spec ? { spec } : {}) });
  if (found) {
    const title = stringProp(props, "summary") ?? found.title;
    return [...(title ? [heading(title)] : []), ...renderOperation(found, page.site.parse, page)];
  }
  if (childBlocks(element, "gb:swagger-response").length > 0 || childBlocks(element, "gb:swagger-parameter").length > 0 || childBlocks(element, "gb:swagger-description").length > 0) {
    return manualOperation(element, page, reference);
  }
  page.check(`{% ${element.name!.slice(3)} %}`, "The API spec is not a file in the repository, so Doxa shows only the method and the path.");
  const baseUrl = stringProp(props, "baseUrl");
  return [component("ApiEndpoint", { ...reference, baseUrl: baseUrl && /^https:/.test(baseUrl) ? baseUrl : undefined })];
};

function heading(title: string): MdNode {
  return { type: "heading", depth: 3, children: [{ type: "text", value: title }] };
}

function firstLink(nodes: readonly MdNode[]): string | undefined {
  for (const node of nodes) {
    const url = node.type === "link" ? node.url : node.children ? firstLink(node.children) : undefined;
    if (url) return url;
  }
  return undefined;
}

const PARAMETER_PLACES: Readonly<Record<string, FieldLocation>> = {
  path: "path", query: "query", header: "header", headers: "header", cookie: "cookie", body: "body", formData: "body",
};

/** The older GitBook block that describes an operation by hand. */
function manualOperation(element: MdNode, page: PageConverter, reference: { method: string; path: string }): MdNode[] {
  const summary = stringProp(element.props, "summary");
  const description: MdNode[] = [];
  const fields: MdNode[] = [];
  const responses: MdNode[] = [];
  for (const child of element.children ?? []) {
    if (child.name === "gb:swagger-parameter") {
      fields.push(apiParam({
        name: stringProp(child.props, "name") ?? "",
        type: (stringProp(child.props, "type") ?? "string").toLowerCase(),
        location: PARAMETER_PLACES[stringProp(child.props, "in") ?? ""] ?? "query",
        required: child.props?.required === true || stringProp(child.props, "required") === "true",
        description: page.convertFlow(child.children),
      }));
    } else if (child.name === "gb:swagger-response") {
      responses.push(...responseExample(child, page));
    } else description.push(...page.convertFlow(child.name === "gb:swagger-description" ? child.children : [child]));
  }
  return [
    ...(summary ? [heading(summary)] : []),
    ...description,
    component("ApiEndpoint", reference, [...responses, ...groupApiParams(fields)]),
  ];
}

function responseExample(element: MdNode, page: PageConverter): MdNode[] {
  const status = /\d{3}/.exec(stringProp(element.props, "status") ?? "")?.[0] ?? "200";
  const flow = page.convertFlow(element.children);
  const example = flow.find((node) => node.type === "code");
  return example ? [component("ApiResponseExample", { status, contentType: "application/json" }, [example])] : [];
}

/** An integration block, such as `{% @mermaid/diagram content="…" %}`. */
function integration(props: Props | undefined): MdNode[] | null {
  const content = stringProp(props, "content");
  return content && /^(?:graph|flowchart|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|journey|mindmap)/.test(content)
    ? convertCode({ type: "code", lang: "mermaid", value: content })
    : null;
}

const columns: ElementConverter = (element, page) => {
  const items = childBlocks(element, "gb:column");
  if (items.length < 2) return page.convertFlow(element.children);
  return [component("Columns", {}, items.map((item) => component("Column", {}, page.convertFlow(item.children)))), ...otherBlocks(element, "gb:column", page)];
};

const unwrap: ElementConverter = (element, page) => page.convertFlow(element.children);

const conditional: ElementConverter = (element, page) => {
  page.check("{% if %}", "GitBook showed this part only to some readers. Doxa shows it to all of them.");
  return page.convertFlow(element.children);
};

const update: ElementConverter = (element, page) => {
  const date = stringProp(element.props, "date");
  const flow = page.convertFlow(element.children);
  return date ? [boldLine(date), ...flow] : flow;
};

const math: ElementConverter = (element) => {
  const value = plainText(element.children ?? []).trim();
  return value ? [{ type: "code", lang: "latex", value }] : [];
};

const blocks = new Map<string, ElementConverter>([
  ["gb:hint", hint],
  ["gb:tabs", tabSet],
  ["gb:tab", unwrap],
  ["gb:stepper", stepper],
  ["gb:step", unwrap],
  ["gb:code", code],
  ["gb:content-ref", contentRef],
  ["gb:page-ref", contentRef],
  ["gb:embed", embed],
  ["gb:file", file],
  ["gb:include", include],
  ["gb:columns", columns],
  ["gb:column", unwrap],
  ["gb:swagger", operation],
  ["gb:openapi", operation],
  ["gb:openapi-operation", operation],
  ["gb:if", conditional],
  ["gb:else", () => []],
  ["gb:updates", unwrap],
  ["gb:update", update],
  ["gb:raw", unwrap],
  ["gb:carousel", unwrap],
  ["gb:math", math],
  ["gb:prompt", unwrap],
]);

export const gitbookBlocks: { get(name: string): ElementConverter | undefined } = {
  get(name) {
    if (!name.startsWith("gb:@")) return blocks.get(name);
    return (element, page) => {
      const diagram = integration(element.props);
      if (diagram) return diagram;
      const url = stringProp(element.props, "url");
      if (url && /^https?:/i.test(url)) return page.embed(url, "");
      page.check(`{% ${name.slice(3)} %}`, "This block comes from a GitBook integration. Doxa kept only its text.");
      return page.convertFlow(element.children);
    };
  },
};
