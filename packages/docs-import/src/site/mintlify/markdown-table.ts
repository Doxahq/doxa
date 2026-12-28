import type { AlignType, PhrasingContent, Table, TableCell, TableRow } from "mdast";

import { propOf, stringPropOf, type CompiledElement, type CompiledNode } from "./compiled-tree";

const SECTIONS = new Set(["thead", "tbody", "tfoot"]);

function markdownChildren(nodes: readonly CompiledNode[], name: string): CompiledElement[] {
  return nodes.filter((node): node is CompiledElement => node.type === "element" && node.kind === "markdown" && node.name === name);
}

/** The rows of a Markdown table: `thead`/`tbody` > `tr`, or `tr` right below. Null when it is not one. */
function rowsOf(table: CompiledElement): CompiledElement[] | null {
  const sections = table.children.filter((node): node is CompiledElement => node.type === "element" && node.kind === "markdown" && SECTIONS.has(node.name));
  const rows = sections.length > 0 ? sections.flatMap((section) => markdownChildren(section.children, "tr")) : markdownChildren(table.children, "tr");
  return rows.length > 0 ? rows : null;
}

/**
 * A Markdown table, from the `Table` component that Mintlify puts around one
 * or from `_components.table`. Null when the element holds something else.
 */
export function markdownTable(table: CompiledElement, phrasing: (nodes: readonly CompiledNode[]) => PhrasingContent[]): Table | null {
  const rows = rowsOf(table);
  if (!rows) return null;
  const cellsOf = (row: CompiledElement) => row.children.filter((node): node is CompiledElement => node.type === "element" && node.kind === "markdown" && (node.name === "th" || node.name === "td"));
  const header = cellsOf(rows[0]!);
  const align = header.map(alignOf);
  const tableRows: TableRow[] = rows.map((row) => ({
    type: "tableRow",
    children: cellsOf(row).map((cell): TableCell => ({ type: "tableCell", children: phrasing(cell.children) })),
  }));
  return { type: "table", align, children: tableRows };
}

function alignOf(cell: CompiledElement): AlignType {
  const style = propOf(cell, "style");
  const fromStyle = style?.kind === "object" ? style.entries.find((entry) => entry.key === "textAlign")?.value : undefined;
  const value = (fromStyle?.kind === "string" ? fromStyle.value : undefined) ?? stringPropOf(cell, "align");
  return value === "left" || value === "right" || value === "center" ? value : null;
}
