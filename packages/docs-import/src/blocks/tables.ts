import { lineText, stringProp, type MdNode, type Props } from "../markdown/nodes";
import { tidyPhrasing } from "../markdown/normalize";
import { cardGrid, card } from "./cards";
import type { PageConverter } from "./page-converter";

const MAX_COLUMNS = 40;

interface SourceCell {
  isHeader: boolean;
  props: Props;
  children: MdNode[];
}

/** An HTML table: a Markdown table, or cards for the GitBook card view. */
export function convertHtmlTable(element: MdNode, page: PageConverter): MdNode[] {
  const { rows, strays } = readRows(element);
  const caption = findChild(element, "caption");
  if (stringProp(element.props, "data-view") === "cards") {
    return convertCardTable(rows, page, stringProp(element.props, "data-card-size") === "large" ? 2 : undefined);
  }

  const grid = spreadCells(rows);
  const columns = Math.min(MAX_COLUMNS, Math.max(0, ...grid.map((row) => row.length)));
  if (columns === 0) return page.convert(element.children);
  const converted = grid.map((row) =>
    Array.from({ length: columns }, (_value, index): MdNode => ({ type: "tableCell", children: convertCell(row[index], page) })),
  );
  const hasHeader = grid[0]!.every((cell) => !cell || cell.isHeader) || converted[0]!.every(isBoldCell);
  const header = hasHeader ? converted[0]! : converted[0]!.map((): MdNode => ({ type: "tableCell", children: [] }));
  // GitBook writes an empty header for a table that has none.
  const body = (hasHeader ? converted.slice(1) : converted).filter((row) => row.some((cell) => cell.children!.length > 0));
  const table: MdNode = {
    type: "table",
    align: Array.from({ length: columns }, (_value, index) => alignment(grid[0]?.[index]?.props)),
    children: [header, ...body].map((children) => ({ type: "tableRow", children })),
  };
  const captionLine = caption ? page.convertLine(caption.children) : [];
  return [...withCaption([table], captionLine), ...page.convertFlow(strays)];
}

/** The caption of a picture or a table is the line of italic text below it. */
export function withCaption(body: MdNode[], caption: MdNode[]): MdNode[] {
  return caption.length > 0 ? [...body, { type: "paragraph", children: tidyPhrasing([{ type: "emphasis", children: caption }]) }] : body;
}

function convertCell(cell: SourceCell | undefined, page: PageConverter): MdNode[] {
  if (!cell) return [];
  if (hasBlock(cell.children)) {
    page.check("<table>", "A table cell held a code block or another table. Doxa tables hold one line of text in a cell.");
  }
  return page.convertLine(cell.children);
}

function hasBlock(nodes: readonly MdNode[]): boolean {
  return nodes.some((node) => {
    if (node.type === "code" && node.value?.includes("\n")) return true;
    if (node.type === "element" && node.name === "table") return true;
    if (node.type === "element" && node.name === "pre" && lineBreaks(node)) return true;
    return node.children !== undefined && hasBlock(node.children);
  });
}

function lineBreaks(node: MdNode): boolean {
  return node.value?.trim().includes("\n") || (node.children ?? []).some(lineBreaks);
}

function isBoldCell(cell: MdNode): boolean {
  return cell.children!.length > 0 && cell.children!.every((node) => node.type === "strong");
}

function alignment(props: Props | undefined): "left" | "right" | "center" | null {
  const value = stringProp(props, "align") ?? /text-align:\s*(\w+)/.exec(stringProp(props, "style") ?? "")?.[1];
  return value === "right" || value === "center" ? value : null;
}

/** The rows, and what stands between them: a browser shows that outside of the table. */
function readRows(element: MdNode): { rows: SourceCell[][]; strays: MdNode[] } {
  const rows: SourceCell[][] = [];
  const strays: MdNode[] = [];
  let looseRow: SourceCell[] | null = null;
  const visit = (nodes: readonly MdNode[], inHead: boolean) => {
    for (const node of nodes) {
      const name = node.type === "element" ? node.name! : "";
      if (name === "td" || name === "th") {
        // A cell without its row.
        if (!looseRow) rows.push((looseRow = []));
        looseRow.push(...readCells([node], inHead));
        continue;
      }
      if (name === "tr") {
        looseRow = null;
        const cells = node.children ?? [];
        rows.push(readCells(cells, inHead));
        strays.push(...cells.filter((cell) => cell.type === "element" && !TABLE_PARTS.has(cell.name!)));
      } else if (TABLE_PARTS.has(name)) visit(node.children ?? [], inHead || name === "thead");
      // The MDX parser can put rows in a paragraph.
      else if (node.type === "paragraph" && node.children?.some((child) => TABLE_PARTS.has(child.name ?? ""))) visit(node.children, inHead);
      else if (name !== "caption" && lineText(node)) strays.push(node);
    }
  };
  visit(element.children ?? [], false);
  return { rows: rows.filter((row) => row.length > 0), strays };
}

const TABLE_PARTS = new Set(["thead", "tbody", "tfoot", "tr", "td", "th", "colgroup"]);

function readCells(nodes: readonly MdNode[], inHead: boolean): SourceCell[] {
  return nodes.flatMap((node) => {
    if (node.type === "paragraph") return readCells(node.children ?? [], inHead);
    if (node.type !== "element" || (node.name !== "td" && node.name !== "th")) return [];
    return [{ isHeader: inHead || node.name === "th", props: node.props ?? {}, children: node.children ?? [] }];
  });
}

/** Markdown has no joined cells: the text stays in the first one, and the others are empty. */
function spreadCells(rows: SourceCell[][]): (SourceCell | undefined)[][] {
  const blocked: number[] = [];
  return rows.map((row) => {
    const line: (SourceCell | undefined)[] = [];
    const skipBlocked = () => {
      while ((blocked[line.length] ?? 0) > 0 && line.length < MAX_COLUMNS) {
        blocked[line.length]! -= 1;
        line.push(undefined);
      }
    };
    for (const cell of row) {
      skipBlocked();
      const width = span(cell.props, "colspan");
      const height = span(cell.props, "rowspan");
      for (let index = 0; index < width && line.length < MAX_COLUMNS; index += 1) {
        blocked[line.length] = height - 1;
        line.push(index === 0 ? cell : undefined);
      }
    }
    skipBlocked();
    return line;
  });
}

function span(props: Props, name: string): number {
  const value = Number(stringProp(props, name) ?? stringProp(props, name === "colspan" ? "colSpan" : "rowSpan") ?? 1);
  return Number.isInteger(value) && value > 1 ? Math.min(value, 1000) : 1;
}

/** GitBook marks what a column of a card table holds on its header cell. */
function convertCardTable(rows: SourceCell[][], page: PageConverter, columns: number | undefined): MdNode[] {
  const [head = [], ...body] = rows;
  const isColumn = (index: number, name: string) => head[index] !== undefined && Object.hasOwn(head[index].props, name);
  const cards = body.flatMap((row): MdNode[] => {
    let href: string | undefined;
    let image: string | undefined;
    const visible: MdNode[][] = [];
    row.forEach((cell, index) => {
      if (isColumn(index, "data-card-target")) href = page.resolveHref(firstUrl(cell.children));
      else if (isColumn(index, "data-card-cover")) image ??= imageOf(cell, page);
      else if (isColumn(index, "data-card-cover-dark")) {
        if (firstUrl(cell.children)) page.check("dark cover of a card", "Doxa shows the light cover of the card in both color modes.");
      } else if (isColumn(index, "data-hidden")) return;
      else {
        const content = page.convertFlow(cell.children);
        if (content.length > 0) visible.push(content);
      }
    });
    const [title = [], ...rest] = visible;
    const links = visible.flat().flatMap(linksIn);
    const isIconOnly = title.length === 1 && !lineText(title);
    const [first = [], ...others] = isIconOnly ? rest : [title, ...rest];
    if (first.length === 0 && !href && !image) return [];
    if (!href && links.length === 1 && links[0]!.url) href = links[0]!.url;
    const [titleBlock, ...titleRest] = first;
    const label = titleBlock ? lineText(titleBlock) : "";
    return [card({ title: label || page.titleOf(href) || "", href, image, body: [...titleRest, ...others.flat()] })];
  });
  return cardGrid(cards, columns);
}

function imageOf(cell: SourceCell, page: PageConverter): string | undefined {
  const url = firstUrl(cell.children);
  return url ? page.resolveImage(url) : undefined;
}

function firstUrl(nodes: readonly MdNode[]): string | undefined {
  for (const node of nodes) {
    const own = node.type === "link" || node.type === "image" ? node.url : stringProp(node.props, "href") ?? stringProp(node.props, "src");
    const url = own ?? (node.children ? firstUrl(node.children) : undefined);
    if (url) return url;
  }
  const words = lineText(nodes);
  return /^https?:\/\/\S+$/.test(words) ? words : undefined;
}

function linksIn(node: MdNode): MdNode[] {
  return node.type === "link" ? [node] : (node.children ?? []).flatMap(linksIn);
}

function findChild(element: MdNode, name: string): MdNode | undefined {
  return element.children?.find((child) => child.type === "element" && child.name === name);
}
