import {
  booleanProp, component, inlineComponent, isComponent, isPhrasing, lineText, plainText, stringListProp, stringProp, text, type MdNode, type Props,
} from "../markdown/nodes";
import { toFlow, toPhrasing } from "../markdown/normalize";
import { apiParam, type FieldLocation } from "./api-fields";
import { card, cardGrid, cardIcon } from "./cards";
import { codeLabel, convertCode, plainCode, tabs } from "./code";
import { accordion } from "./html-elements";
import { boldLine, note, withImageDefaults, type ElementConverter, type PageConverter } from "./page-converter";
import { doxaColor, readImageOptions } from "./styles";
import { withCaption } from "./tables";

const unwrap: ElementConverter = (element, page) => page.convertFlow(element.children);
const inline: ElementConverter = (element, page) => page.convert(element.children);

/** Mintlify shows only an icon at the top of a callout, so it gets no title here. */
function callout(type: "note" | "success" | "warning" | "danger"): ElementConverter {
  return (element, page) => {
    const flow = page.convertFlow(element.children);
    const title = stringProp(element.props, "title");
    return flow.length > 0 || title ? [note(type, flow, title)] : [];
  };
}

/** `<Callout type="warning">`: the names of Mintlify and of the tools that people copy from. */
const freeCallout: ElementConverter = (element, page) => {
  const kind = (stringProp(element.props, "type") ?? stringProp(element.props, "intent") ?? "").toLowerCase();
  const color = doxaColor(stringProp(element.props, "color"));
  if (/warn|caution/.test(kind) || color === "yellow" || color === "orange") return callout("warning")(element, page);
  if (/danger|error|critical/.test(kind) || color === "red") return callout("danger")(element, page);
  if (/tip|success|check/.test(kind) || color === "green") return callout("success")(element, page);
  return callout("note")(element, page);
};

function childrenNamed(element: MdNode, names: ReadonlySet<string>): MdNode[] {
  return (element.children ?? []).flatMap((child) => {
    if (child.type === "element" && names.has(child.name ?? "")) return [child];
    // A wrapper, or a paragraph that the parser put around components on one line.
    return child.type === "paragraph" || (child.type === "element" && child.name === "div") ? childrenNamed(child, names) : [];
  });
}

const TAB = new Set(["Tab", "TabItem"]);
const STEP = new Set(["Step"]);

const tabSet: ElementConverter = (element, page) => {
  const items = childrenNamed(element, TAB);
  if (items.length === 0) return page.convertFlow(element.children);
  return [
    ...tabs(items.map((item) => ({
      label: stringProp(item.props, "title") ?? stringProp(item.props, "label") ?? stringProp(item.props, "value") ?? "",
      children: page.convertFlow(item.children),
    }))),
    ...page.convertFlow(withoutNamed(element, TAB)),
  ];
};

/** What an author left between the parts that `childrenNamed` finds. */
function withoutNamed(element: MdNode, names: ReadonlySet<string>): MdNode[] {
  return (element.children ?? []).filter((child) => !names.has(child.name ?? "") && childrenNamed({ ...element, children: [child] }, names).length === 0);
}

const steps: ElementConverter = (element, page) => {
  const items = childrenNamed(element, STEP);
  if (items.length === 0) {
    // The steps can come from a snippet.
    const flow = page.convertFlow(element.children);
    const isSteps = flow.length > 0 && flow.every((node) => isComponent(node, "Step"));
    return isSteps ? [component("Step", {}, flow.flatMap((node) => node.children!))] : flow;
  }
  const converted: MdNode[] = [];
  for (const child of page.convertFlow(element.children)) {
    if (isComponent(child, "Step")) converted.push(...child.children!);
    else if (converted.length > 0) converted.at(-1)!.children!.push(child);
    else converted.push(component("StepItem", {}, [child]));
  }
  return [component("Step", {}, converted)];
};

const step: ElementConverter = (element, page) => {
  const title = stringProp(element.props, "title");
  return [component("Step", {}, [component("StepItem", { title: title && lineText(page.convert([text(title)])) }, page.convertFlow(element.children))])];
};

const mintlifyCard: ElementConverter = (element, page) => {
  const { props } = element;
  const image = stringProp(props, "img") ?? stringProp(props, "image");
  const description = stringProp(props, "description");
  const cta = stringProp(props, "cta");
  const body = page.convertFlow(element.children);
  return [card({
    title: stringProp(props, "title") ?? "",
    href: page.resolveHref(stringProp(props, "href")),
    ...cardIcon(props?.icon, page),
    image: image ? page.resolveImage(image) : undefined,
    body: [...(description ? toFlow([text(description)]) : []), ...body, ...(cta ? toFlow([text(cta)]) : [])],
    onInnerLink: () => page.check("link in a card", "The whole card is a link, so the link in its text became normal text."),
  })];
};

/** The columns that the author chose. Mintlify takes two when there is no number. */
function columnCount(props: Props | undefined): number {
  const columns = Number(stringProp(props, "cols") ?? 2);
  return Number.isInteger(columns) ? Math.min(4, Math.max(1, columns)) : 2;
}

/** Cards in a grid. Any other content gets columns. */
const cards: ElementConverter = (element, page) => {
  const columns = columnCount(element.props);
  const parts = gridParts(element.children ?? []).map((part) => page.convertFlow([part])).filter((flow) => flow.length > 0);
  const flat = parts.flat().flatMap((node) => (isComponent(node, "CardGrid") && parts.length === 1 ? node.children! : [node]));
  if (flat.every((node) => isComponent(node, "Card"))) return cardGrid(flat, columns);
  const cells = parts.map((flow) => (flow.length === 1 && isComponent(flow[0], "Column") ? flow[0]! : component("Column", {}, flow)));
  return [component("Columns", { columns: String(columns) }, cells)];
};

const column: ElementConverter = (element, page) => [component("Column", {}, page.convertFlow(element.children))];

/** The parts of a grid. The parser puts parts that stand on one line in a paragraph. */
function gridParts(children: readonly MdNode[]): MdNode[] {
  return children.flatMap((child) => {
    if (child.type === "text" && !child.value!.trim()) return [];
    const isLine = child.type === "paragraph" && child.children!.every((part) => part.type === "element" || (part.type === "text" && !part.value!.trim()));
    return isLine ? gridParts(child.children!) : [child];
  });
}

const disclosure: ElementConverter = (element, page) => {
  const description = stringProp(element.props, "description");
  const flow = page.convertFlow(element.children);
  return accordion(
    stringProp(element.props, "title") ?? "",
    description ? [...toFlow([text(description)]), ...flow] : flow,
    booleanProp(element.props, "defaultOpen"),
    page.icon(element.props?.icon),
  );
};

const frame: ElementConverter = (element, page) => {
  const line = (name: string): MdNode[] => {
    const value = stringProp(element.props, name);
    return value ? page.convertLine(page.site.parse(value)) : [];
  };
  const body = withImageDefaults(page.convertFlow(element.children), { align: "center" });
  return [...toFlow(line("hint")), ...withCaption(body, line("caption"))];
};

/** Code blocks for the same task: one tab for each. */
const codeGroup: ElementConverter = (element, page) => {
  const codes = codeBlocks(page.withSnippets(element.children ?? []));
  if (codes.length < 2) return page.convertFlow(element.children);
  return tabs(codes.map((node, index) => ({ label: codeLabel(node, `Example ${index + 1}`), children: [plainCode(node)] })));
};

function codeBlocks(nodes: readonly MdNode[]): MdNode[] {
  return nodes.flatMap((node) => (node.type === "code" ? [node] : codeBlocks(node.children ?? [])));
}

const requestExample: ElementConverter = (element, page) => {
  const codes = codeBlocks(page.withSnippets(element.children ?? []));
  if (!page.isApiPage || codes.length === 0) return codeGroup(element, page);
  return codes.map((node, index) => {
    const label = codeLabel(node, `Example ${index + 1}`);
    return component("ApiRequestExample", { client: label, lang: node.lang || "text", label }, [plainCode(node)]);
  });
};

const responseExample: ElementConverter = (element, page) => {
  const codes = codeBlocks(page.withSnippets(element.children ?? []));
  if (!page.isApiPage || codes.length === 0) return codeGroup(element, page);
  return codes.map((node) => {
    const status = /\b[1-5]\d\d\b/.exec(codeLabel(node, ""))?.[0] ?? "200";
    return component("ApiResponseExample", { status, contentType: "application/json" }, [plainCode(node)]);
  });
};

const PLACES: readonly FieldLocation[] = ["path", "query", "header", "cookie", "body"];

function field(readPlace: (element: MdNode, page: PageConverter) => { name: string; location: FieldLocation | undefined }): ElementConverter {
  return (element, page) => {
    const { props } = element;
    const { name, location } = readPlace(element, page);
    const description = page.convertFlow(element.children);
    const labels = [...stringListProp(props, "pre"), ...stringListProp(props, "post"), ...(booleanProp(props, "deprecated") ? ["deprecated"] : [])];
    if (labels.length > 0) description.unshift(badgeLine(labels));
    const defaultValue = props?.default ?? props?.initialValue;
    return [
      apiParam({
        name: name || "value",
        type: stringProp(props, "type"),
        location,
        required: booleanProp(props, "required"),
        description,
        // Mintlify shows it only in the field of the playground.
        example: stringProp(props, "placeholder"),
        defaultValue: defaultValue === undefined ? undefined : typeof defaultValue === "object" ? defaultValue.code.trim() : String(defaultValue),
      }),
    ];
  };
}

/** Labels beside each other on one line. */
function badgeLine(labels: readonly string[]): MdNode {
  return {
    type: "paragraph",
    children: labels.flatMap((label, index) => [...(index > 0 ? [text(" ")] : []), inlineComponent("Badge", {}, [text(label)])]),
  };
}

const paramField = field(({ props }, page) => {
  const place = PLACES.find((name) => stringProp(props, name));
  // Off an API page, `path` and `body` are only the way to give a name.
  return { name: (place && stringProp(props, place)) ?? stringProp(props, "name") ?? "", location: page.isApiPage ? place : undefined };
});

const responseField = field(({ props }, page) => ({ name: stringProp(props, "name") ?? "", location: page.isApiPage ? "response" : undefined }));

const tooltip: ElementConverter = (element, page) => {
  const { props } = element;
  const children = toPhrasing(page.convert(element.children));
  const tip = stringProp(props, "tip");
  const title = stringProp(props, "headline");
  if (children.length === 0 || (!tip && !title)) return children;
  const href = page.resolveHref(stringProp(props, "href"));
  return [inlineComponent("Tooltip", { tip, title, href, cta: href ? stringProp(props, "cta") : undefined }, children)];
};

const icon: ElementConverter = (element, page) => {
  const name = page.icon(element.props?.icon);
  return name ? [inlineComponent("Icon", { icon: name, color: doxaColor(stringProp(element.props, "color")) })] : [];
};

const badge: ElementConverter = (element, page) => {
  const children = page.convert(element.children);
  if (children.length === 0 || !children.every(isPhrasing)) return children;
  return [inlineComponent("Badge", { color: doxaColor(stringProp(element.props, "color")), icon: page.icon(element.props?.icon) }, children)];
};

const update: ElementConverter = (element, page) => {
  const label = stringProp(element.props, "label") ?? stringProp(element.props, "title");
  const description = stringProp(element.props, "description");
  const tags = stringListProp(element.props, "tags");
  return [
    ...(label ? [{ type: "heading", depth: 2, children: [text(label)] }] : []),
    ...(description ? [{ type: "paragraph", children: [{ type: "emphasis", children: [text(description)] }] }] : []),
    ...(tags.length > 0 ? [badgeLine(tags)] : []),
    ...page.convertFlow(element.children),
  ];
};

const view: ElementConverter = (element, page) => {
  const title = stringProp(element.props, "title");
  return [...(title ? [boldLine(title)] : []), ...page.convertFlow(element.children)];
};

const snippet: ElementConverter = (element, page) => {
  const file = stringProp(element.props, "file") ?? stringProp(element.props, "src");
  const found = file && (page.findFile(`/snippets/${file.replace(/^\/?(?:_?snippets\/)?/, "")}`) ?? page.findFile(`/_snippets/${file}`) ?? page.findFile(file));
  if (found) return page.include(found, element.props, element.children);
  page.check("<Snippet>", "The snippet file does not exist in the source.");
  return page.convertFlow(element.children);
};

const treeItems = (element: MdNode): MdNode[] =>
  childrenNamed(element, new Set(["Tree.Folder", "Tree.File", "Folder", "File"])).map((child) => {
    const name = stringProp(child.props, "name") ?? "";
    return /Folder$/.test(child.name!)
      ? component("Folder", { name, defaultOpen: booleanProp(child.props, "defaultOpen") || undefined }, treeItems(child))
      : component("File", { name });
  });

const tree: ElementConverter = (element) => [component("FileTree", {}, treeItems(element))];

const mermaidChart: ElementConverter = (element) => {
  const chart = stringProp(element.props, "chart") ?? plainText(element.children ?? []);
  return chart.trim() ? convertCode({ type: "code", lang: "mermaid", value: chart }) : [];
};

/** Mintlify can show a part only to people or only to AI agents. */
const visibility: ElementConverter = (element, page) => (stringProp(element.props, "for") === "agents" ? [] : page.convertFlow(element.children));

const nextImage: ElementConverter = (element, page) => {
  const url = stringProp(element.props, "src");
  return url ? page.convertImage(url, stringProp(element.props, "alt") ?? "", undefined, readImageOptions(element.props)) : [];
};

const video: ElementConverter = (element, page) => {
  const { props } = element;
  const id = stringProp(props, "id");
  const url = stringProp(props, "src") ?? stringProp(props, "url") ?? (id ? `https://www.youtube.com/watch?v=${id}` : undefined);
  return url ? page.embed(url, stringProp(props, "title") ?? "") : [];
};

const colorSwatch: ElementConverter = (element, page) => {
  const value = stringProp(element.props, "value");
  const name = stringProp(element.props, "name");
  if (!value) return page.convertFlow(element.children);
  return toFlow([text(name ? `${name}: ` : ""), { type: "inlineCode", value }]);
};

export const mintlifyComponents: ReadonlyMap<string, ElementConverter> = new Map<string, ElementConverter>([
  ["Note", callout("note")],
  ["Info", callout("note")],
  ["Tip", callout("success")],
  ["Check", callout("success")],
  ["Success", callout("success")],
  ["Warning", callout("warning")],
  ["Danger", callout("danger")],
  ["Error", callout("danger")],
  ["Callout", freeCallout],
  ["Tabs", tabSet],
  ["Tab", view],
  ["CodeGroup", codeGroup],
  ["CodeBlock", unwrap],
  ["Steps", steps],
  ["Step", step],
  ["Card", mintlifyCard],
  ["Tile", mintlifyCard],
  ["CardGroup", cards],
  ["Cards", cards],
  ["Columns", cards],
  ["Column", column],
  ["Tiles", cards],
  ["Accordion", disclosure],
  ["AccordionItem", disclosure],
  ["Expandable", disclosure],
  ["AccordionGroup", unwrap],
  ["Frame", frame],
  ["ParamField", paramField],
  ["Param", paramField],
  ["ResponseField", responseField],
  ["RequestExample", requestExample],
  ["ResponseExample", responseExample],
  ["Tooltip", tooltip],
  ["Icon", icon],
  ["Badge", badge],
  ["Update", update],
  ["Snippet", snippet],
  ["Panel", unwrap],
  ["View", view],
  ["Banner", unwrap],
  ["Visibility", visibility],
  ["Tree", tree],
  ["FileTree", tree],
  ["Mermaid", mermaidChart],
  ["Image", nextImage],
  ["Img", nextImage],
  ["YouTube", video],
  ["Youtube", video],
  ["Video", video],
  ["Latex", (element) => (lineText(element.children ?? []) ? [{ type: "inlineCode", value: lineText(element.children ?? []) }] : [])],
  ["Color", unwrap],
  ["Color.Row", unwrap],
  ["Color.Item", colorSwatch],
  ["Fragment", inline],
  ["React.Fragment", inline],
]);
