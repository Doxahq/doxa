import remarkGfm from "remark-gfm";
import remarkMdx from "remark-mdx";
import remarkStringify from "remark-stringify";
import { unified } from "unified";
import type { Root } from "mdast";

import type { MdNode } from "./nodes";

/** The Markdown style of every Doxa writer (`MDX_FORMAT_OPTIONS`), without aligned table columns. */
const writer = unified()
  .use(remarkMdx)
  .use(remarkGfm, { tablePipeAlign: false })
  .use(remarkStringify, {
    bullet: "-",
    bulletOrdered: ".",
    emphasis: "_",
    strong: "*",
    fence: "`",
    rule: "-",
    setext: false,
    listItemIndent: "one",
    incrementListMarker: true,
  });

export function stringifyBlocks(nodes: readonly MdNode[]): string {
  nodes.forEach(guardModuleKeyword);
  return writer.stringify({ type: "root", children: nodes } as unknown as Root);
}

/** A paragraph that starts with the word `import` or `export` reads as a JavaScript line in MDX. */
function guardModuleKeyword(node: MdNode): void {
  const first = node.type === "paragraph" ? node.children?.[0] : undefined;
  const match = first?.type === "text" ? /^(import|export)\b/.exec(first.value ?? "") : null;
  if (!match) return;
  const letter = { type: "html", value: `&#${match[1]!.charCodeAt(0)};` };
  node.children = [letter, { type: "text", value: first!.value!.slice(1) }, ...node.children!.slice(1)];
}

/** A code fence that is longer than every run of backticks in the code. */
export function codeFence(code: string, language = ""): string {
  let longest = 2;
  for (const run of code.matchAll(/`+/g)) longest = Math.max(longest, run[0].length);
  const fence = "`".repeat(longest + 1);
  return `${fence}${language}\n${code}\n${fence}`;
}
