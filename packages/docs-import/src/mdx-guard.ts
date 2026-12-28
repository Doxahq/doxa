import { parseRuntimeMdx } from "@doxahq/mdx-runtime";

import { plainText, type MdNode } from "./markdown/nodes";
import { codeFence, stringifyBlocks } from "./markdown/stringify";

const MAX_DEPTH = 12;

/**
 * The MDX source of a page that the Doxa parser accepts. A block that the
 * parser refuses becomes a code block with its text, and `onDegraded` hears of
 * it. Only the smallest block changes.
 */
export function writeGuardedBlocks(nodes: MdNode[], onDegraded: (reason: string) => void): string {
  const source = tryWrite(nodes);
  if (source !== null && parseProblem(source) === null) return source;
  const guarded = guardNodes(nodes, onDegraded, 0);
  const second = tryWrite(guarded);
  if (second !== null && parseProblem(second) === null) return second;
  onDegraded("The blocks of the page do not work together.");
  return `${codeFence(plainText(nodes), "text")}\n`;
}

/** The message of the Doxa parser, or null when it accepts the source. */
export function parseProblem(source: string): string | null {
  try {
    parseRuntimeMdx(source);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "The parser refused the text.";
  }
}

function guardNodes(nodes: readonly MdNode[], onDegraded: (reason: string) => void, depth: number): MdNode[] {
  return nodes.map((node) => {
    const problem = problemOf(node);
    if (problem === null) return node;
    if (depth < MAX_DEPTH && node.type === "mdxJsxFlowElement" && node.children?.length) {
      const repaired = { ...node, children: guardNodes(node.children, onDegraded, depth + 1) };
      if (problemOf(repaired) === null) return repaired;
    }
    onDegraded(problem);
    return { type: "code", lang: "text", value: plainText(node) };
  });
}

function problemOf(node: MdNode): string | null {
  const source = tryWrite([node]);
  return source === null ? "The block could not be written as Markdown." : parseProblem(source);
}

function tryWrite(nodes: readonly MdNode[]): string | null {
  try {
    return stringifyBlocks(nodes);
  } catch {
    return null;
  }
}
