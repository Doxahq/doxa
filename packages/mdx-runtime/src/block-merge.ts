import { formatMdx, parseMdxTree } from "./format";

/**
 * Keeps the original bytes of every block that an edit did not change.
 *
 * A writer that edits a page returns the whole page in the Doxa style, so a
 * block that it did not touch can still come back with other spacing, list
 * markers or prop quotes. On an adopted (imported) site those bytes are the
 * old site's own, so the merge puts them back: a block of the new page that is
 * equal in meaning to a block of the old page takes the old text, and only
 * changed or new blocks keep the writer's text.
 */

export interface BlockMergeResult {
  /** The new body, with the old bytes of every unchanged block. */
  content: string;
  /**
   * The part of the page that the edit changed, from 0 to 1: one minus the
   * unchanged blocks over the larger block count of the two versions. A new
   * page, or a body that does not parse, counts as 1.
   */
  changedShare: number;
}

interface SourceBlock {
  raw: string;
  /** The text before the block, back to the end of the block above it. */
  gapBefore: string;
  key: string;
}

/** Above this many block pairs, the alignment costs more than it saves. */
const MAX_ALIGNMENT_CELLS = 4_000_000;

/** Bodies only: the caller strips the frontmatter of both versions. */
export function mergeUnchangedBlocks(previousBody: string, nextBody: string): BlockMergeResult {
  const previous = splitBlocks(previousBody);
  const next = splitBlocks(nextBody);
  if (!previous || !next || previous.blocks.length === 0) return { content: nextBody, changedShare: 1 };
  if (previous.blocks.length * next.blocks.length > MAX_ALIGNMENT_CELLS) return { content: nextBody, changedShare: 1 };

  const matches = alignBlocks(previous.blocks, next.blocks);
  const total = Math.max(previous.blocks.length, next.blocks.length);
  return {
    content: joinBlocks(previous, next, matches),
    changedShare: total === 0 ? 0 : 1 - matches.size / total,
  };
}

interface SplitBody {
  blocks: SourceBlock[];
  /** The text after the last block. */
  tail: string;
}

function splitBlocks(body: string): SplitBody | null {
  let children;
  try {
    children = parseMdxTree(body).children;
  } catch {
    return null;
  }
  const blocks: SourceBlock[] = [];
  let end = 0;
  for (const node of children) {
    const start = node.position?.start.offset;
    const stop = node.position?.end.offset;
    if (start === undefined || stop === undefined) return null;
    const raw = body.slice(start, stop);
    blocks.push({ raw, gapBefore: body.slice(end, start), key: blockKey(raw) });
    end = stop;
  }
  return { blocks, tail: body.slice(end) };
}

/** Two blocks are equal in meaning when they read the same in the Doxa style, whatever their spacing. */
function blockKey(raw: string): string {
  return formatMdx(raw).replace(/\s+/g, " ").trim();
}

/**
 * The longest run of equal blocks in the same order (longest common
 * subsequence): the index of the old block for each new block that kept it.
 */
function alignBlocks(previous: readonly SourceBlock[], next: readonly SourceBlock[]): Map<number, number> {
  const rows = previous.length + 1;
  const columns = next.length + 1;
  const lengths = new Uint32Array(rows * columns);
  for (let row = previous.length - 1; row >= 0; row--) {
    for (let column = next.length - 1; column >= 0; column--) {
      const at = row * columns + column;
      lengths[at] = previous[row]!.key === next[column]!.key
        ? lengths[at + columns + 1]! + 1
        : Math.max(lengths[at + columns]!, lengths[at + 1]!);
    }
  }
  const matches = new Map<number, number>();
  let row = 0;
  let column = 0;
  while (row < previous.length && column < next.length) {
    if (previous[row]!.key === next[column]!.key) {
      matches.set(column, row);
      row++;
      column++;
    } else if (lengths[(row + 1) * columns + column]! >= lengths[row * columns + column + 1]!) {
      row++;
    } else {
      column++;
    }
  }
  return matches;
}

/**
 * The new blocks in their order. Between two blocks that stood next to each
 * other in the old page, the old gap stays too, so an untouched stretch of
 * the page keeps every byte. Elsewhere the gap of the new page stays.
 */
function joinBlocks(previous: SplitBody, next: SplitBody, matches: ReadonlyMap<number, number>): string {
  let content = "";
  let previousOld: number | undefined;
  next.blocks.forEach((block, index) => {
    const old = matches.get(index);
    const followsOld = old !== undefined && (index === 0 ? old === 0 : previousOld !== undefined && old === previousOld + 1);
    content += followsOld ? previous.blocks[old]!.gapBefore : block.gapBefore;
    content += old === undefined ? block.raw : previous.blocks[old]!.raw;
    previousOld = old;
  });
  const endsOnOldLast = previousOld !== undefined && previousOld === previous.blocks.length - 1;
  return content + (endsOnOldLast ? previous.tail : next.tail);
}
