import { isPhrasing, paragraph, text, type MdNode } from "./nodes";

/**
 * Makes a list of blocks from mixed nodes: text and inline nodes in a row
 * become a paragraph, and empty paragraphs go away.
 */
export function toFlow(nodes: readonly MdNode[]): MdNode[] {
  const flow: MdNode[] = [];
  let run: MdNode[] = [];
  const flush = () => {
    const children = tidyPhrasing(run);
    if (children.length > 0) flow.push(paragraph(children));
    run = [];
  };
  for (const node of nodes) {
    if (isPhrasing(node)) run.push(node);
    else {
      flush();
      flow.push(node);
    }
  }
  flush();
  return flow;
}

/** Makes inline nodes from blocks, for a place that holds only text: a heading, a link, a table cell. */
export function toPhrasing(nodes: readonly MdNode[]): MdNode[] {
  const parts: MdNode[] = [];
  const addBlock = (children: MdNode[]) => {
    if (children.length === 0) return;
    if (parts.length > 0) parts.push(text(" "));
    parts.push(...children, text(" "));
  };
  for (const node of nodes) {
    if (isPhrasing(node)) parts.push(node);
    else if (node.type === "code") addBlock([{ type: "inlineCode", value: (node.value ?? "").replace(/\s+/g, " ").trim() || " " }]);
    else if (node.type === "heading") addBlock([{ type: "strong", children: toPhrasing(node.children ?? []) }]);
    else if (node.type === "list") {
      for (const item of node.children ?? []) addBlock([text("• "), ...toPhrasing(item.children ?? [])]);
    } else if (node.type === "html" || node.type === "thematicBreak") continue;
    else {
      const title = node.attributes?.find((attribute) => attribute.name === "title")?.value;
      if (title) addBlock([{ type: "strong", children: [text(title)] }]);
      addBlock(toPhrasing(node.children ?? []));
    }
  }
  return tidyPhrasing(parts);
}

/**
 * Tidies inline nodes, so the writer does not have to escape them: joins text,
 * moves spaces out of bold and links, and trims both ends.
 */
export function tidyPhrasing(nodes: readonly MdNode[]): MdNode[] {
  const result = joinPhrasing(nodes);
  while (result.length > 0) {
    const first = result[0]!;
    if (first.type === "break") result.shift();
    else if (first.type === "text") {
      first.value = first.value!.replace(/^\s+/, "");
      if (first.value) break;
      result.shift();
    } else break;
  }
  while (result.length > 0) {
    const last = result.at(-1)!;
    if (last.type === "break") result.pop();
    else if (last.type === "text") {
      last.value = last.value!.replace(/\s+$/, "");
      if (last.value) break;
      result.pop();
    } else break;
  }
  return result;
}

function joinPhrasing(nodes: readonly MdNode[]): MdNode[] {
  const result: MdNode[] = [];
  const push = (node: MdNode) => {
    const last = result.at(-1);
    if (node.type === "text") {
      if (!node.value) return;
      if (last?.type === "text") {
        last.value = joinText(last.value!, node.value);
        return;
      }
      if (last?.type === "break") node = text(node.value.replace(/^\s+/, ""));
      result.push(text(node.value!));
      return;
    }
    if (node.type === "break" && last?.type === "text") last.value = last.value!.replace(/[ \t]+$/, "");
    // `**a****b**` does not read back as two bold parts.
    if ((node.type === "strong" || node.type === "emphasis") && last?.type === node.type) {
      last.children = joinPhrasing([...last.children!, ...node.children!]);
      return;
    }
    result.push(node);
  };
  for (const node of nodes) {
    if (!MARKS.has(node.type)) {
      push(node);
      continue;
    }
    let children = joinPhrasing(node.children ?? []);
    // A mark in the same mark says nothing more.
    children = children.flatMap((child) => (child.type === node.type && node.type !== "link" ? child.children! : [child]));
    const before = children[0]?.type === "text" && /^\s/.test(children[0].value!);
    const after = children.at(-1)?.type === "text" && /\s$/.test(children.at(-1)!.value!);
    children = tidyPhrasing(children);
    if (before || children.length === 0) push(text(" "));
    if (children.length > 0) push({ ...node, children });
    if (after && children.length > 0) push(text(" "));
  }
  return result;
}

const MARKS = new Set(["strong", "emphasis", "delete", "link"]);

function joinText(left: string, right: string): string {
  return /[ \t]$/.test(left) && /^[ \t]/.test(right) ? left.replace(/[ \t]+$/, "") + right : left + right;
}
