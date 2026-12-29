import type { GeneratedPageContent } from "@doxahq/agent";
import type { PreviousPageText } from "@doxahq/contracts";
import { extractSeedConflicts, formatSeedConflicts } from "@doxahq/contracts/generation-reviews";
import { readFrontmatter } from "@doxahq/mdx-runtime";
import { mergeUnchangedBlocks } from "@doxahq/mdx-runtime/block-merge";

/**
 * The text that each page of an adopted run starts from, by stable page ID:
 * the imported page of a first run (the seed), or the published version of a
 * later one. Bodies only, without frontmatter.
 */
export function adoptedBaseBodies(input: {
  seedPages?: Readonly<Record<string, string>>;
  previousPages?: Readonly<Record<string, PreviousPageText>>;
}): Map<string, string> {
  const bodies = new Map<string, string>();
  for (const [pageId, previous] of Object.entries(input.previousPages ?? {})) {
    bodies.set(pageId, readFrontmatter(previous.content).content);
  }
  for (const [pageId, seed] of Object.entries(input.seedPages ?? {})) bodies.set(pageId, seed);
  return bodies;
}

/**
 * Puts the old bytes back into every block that the writer did not change.
 * The writer returns the whole page in the Doxa style; on an adopted site the
 * untouched blocks must stay as the old site wrote them. The trailing list of
 * changes stays at the end, for the review to read.
 */
export function keepImportedBytes(page: GeneratedPageContent, baseBody: string | undefined): GeneratedPageContent {
  if (baseBody === undefined) return page;
  const { content: body } = readFrontmatter(page.content);
  const head = page.content.slice(0, page.content.length - body.length);
  const { content: written, conflicts } = extractSeedConflicts(body);
  const merged = mergeUnchangedBlocks(baseBody, written).content;
  const changes = conflicts.length > 0 ? `\n${formatSeedConflicts(conflicts)}\n` : "";
  return { ...page, content: `${head}${merged.trimEnd()}\n${changes}` };
}
