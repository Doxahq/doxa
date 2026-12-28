import type { DocsImportDifference } from "@doxahq/contracts/docs-import";
import { squash, squashCode, type PageFacts, type PageLink, type TextBlock } from "./page-facts";
import { decodeEntities } from "../text";
import { SAME_PAGE } from "./site-address";

const MAX_DETAIL_LENGTH = 200;
/** How far the pieces of one sentence can be apart, for example around the text of a tooltip. */
const PIECE_DISTANCE = 200;
const MAX_PLACES = 50;

/** A difference with the complete text that the other page must hold. */
interface Found extends DocsImportDifference {
  evidence: readonly string[];
}

export interface CompareOptions {
  /** The page that a redirect of the new site opens. */
  resolve(target: string): string;
}

/**
 * Lists what one page has and the other one does not. It compares content
 * only: each docs tool has its own design, and Doxa draws the imported pages
 * in the Doxa design.
 */
export function findDifferences(live: PageFacts, doxa: PageFacts, options: CompareOptions): DocsImportDifference[] {
  // An endpoint page mixes the text of the author with the tool's own playground and examples.
  const isEndpoint = live.isEndpoint || doxa.isEndpoint;
  const onlyLive = [
    ...(isEndpoint ? [] : missingBlocks(live.blocks, doxa, "live")),
    ...(isEndpoint ? [] : missingCode(live, doxa, "live")),
    ...missingLinks(live.links, doxa.links, "live", options),
    ...missingImages(live, doxa, "live"),
    ...missingMedia(live, doxa),
  ];
  const onlyDoxa = [
    ...missingBlocks(doxa.blocks, live, "doxa"),
    ...(isEndpoint ? [] : missingCode(doxa, live, "doxa")),
    ...missingLinks(doxa.links, live.links, "doxa", options),
    ...missingImages(doxa, live, "doxa"),
  ];
  return [...onlyLive, ...withoutHidden(onlyDoxa, live.hidden), ...wrongOrder(live, doxa)].map(({ evidence: _evidence, ...found }) => found);
}

/** Drops what the live page holds in a tab that nobody opened yet. */
function withoutHidden(found: readonly Found[], hidden: string): Found[] {
  if (found.length === 0) return [];
  const source = readHiddenText(hidden);
  const text = squash(source);
  const code = squashCode(source);
  return found.filter(({ kind, evidence }) =>
    kind === "text" || kind === "heading"
      ? !evidence.every((part) => text.includes(squash(part)))
      : !evidence.every((part) => code.includes(squashCode(part))),
  );
}

/**
 * The text in the scripts and templates of a page in three forms: as it stands, without
 * its HTML tags, and only the strings of its JSX,
 * `_jsx(span, { children: \`text\` })`. The last two join a line of code
 * that a highlighter cut into many pieces.
 */
function readHiddenText(hidden: string): string {
  const source = hidden
    // Next.js sends the page in pieces of a fixed size.
    .replace(/"\]\)\s*self\.__next_f\.push\(\[1,"/g, "")
    .replace(/\\u([0-9a-f]{4})/gi, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\[nrt]/g, " ")
    .replace(/\\+/g, "");
  const strings = source.match(/(?<=children:|[[,])`[^`]*`/g) ?? [];
  return decodeEntities([source, source.replace(/<\/?[a-z][^<>]*>/gi, ""), strings.map((string) => string.slice(1, -1)).join("")].join("\n"));
}

function missingBlocks(blocks: readonly TextBlock[], other: PageFacts, side: "live" | "doxa"): Found[] {
  const seen = new Set<string>();
  return blocks.flatMap((block) => {
    const key = squash(block.text);
    if (!key || seen.has(key) || (side === "live" && isDesignText(block.text))) return [];
    seen.add(key);
    if (other.text.includes(key) || other.codeText.includes(squashCode(block.text)) || hasPieces(block, key.length, other.text)) return [];
    return [difference(block.isHeading ? "heading" : "text", side, missingPiece(block, other.text), block.parts)];
  });
}

/** The number of a step, and the title that Mintlify gives each callout. Doxa has its own form of both. */
function isDesignText(text: string): boolean {
  return /^(?:\d{1,2}|check|danger|info|note|tip|warning)$/i.test(text);
}

/** True when the pieces of the block are near each other, with other text between them. */
function hasPieces(block: TextBlock, length: number, text: string): boolean {
  const pieces = block.parts.map(squash).filter(Boolean).sort((a, b) => b.length - a.length);
  const [longest, ...rest] = pieces;
  if (!longest || rest.length === 0) return false;
  let at = text.indexOf(longest);
  for (let place = 0; at >= 0 && place < MAX_PLACES; place++, at = text.indexOf(longest, at + 1)) {
    const near = text.slice(Math.max(0, at - length - PIECE_DISTANCE), at + longest.length + length + PIECE_DISTANCE);
    if (rest.every((piece) => near.includes(piece))) return true;
  }
  return false;
}

/** The first piece that is really missing says more than a long paragraph. */
function missingPiece(block: TextBlock, text: string): string {
  return block.parts.find((part) => part.length > 20 && !text.includes(squash(part))) ?? block.text;
}

/** The headings that both pages have once must come in the same order. */
function wrongOrder(live: PageFacts, doxa: PageFacts): Found[] {
  const inLive = singleHeadings(live);
  const inDoxa = singleHeadings(doxa);
  const expected = [...inLive.keys()].filter((key) => inDoxa.has(key));
  const actual = [...inDoxa.keys()].filter((key) => inLive.has(key));
  const at = expected.findIndex((key, index) => key !== actual[index]);
  return at < 0 ? [] : [difference("order", "both", inLive.get(expected[at]!)!)];
}

function singleHeadings({ blocks }: PageFacts): Map<string, string> {
  const headings = new Map<string, string>();
  const repeated = new Set<string>();
  for (const { text, isHeading } of blocks) {
    const key = squash(text);
    if (!isHeading || !key) continue;
    if (headings.has(key)) repeated.add(key);
    headings.set(key, text);
  }
  for (const key of repeated) headings.delete(key);
  return headings;
}

function missingCode(page: PageFacts, other: PageFacts, side: "live" | "doxa"): Found[] {
  return page.code.flatMap((code) => {
    const key = squashCode(code);
    return !key || other.codeText.includes(key) || other.text.includes(squash(code)) ? [] : [difference("code", side, code.trim(), [code])];
  });
}

function missingLinks(links: readonly PageLink[], others: readonly PageLink[], side: "live" | "doxa", { resolve }: CompareOptions): Found[] {
  const keyOf = (target: string): string => anyBranch(resolve(target)).toLowerCase();
  const known = new Set(others.map(({ target }) => keyOf(target)));
  const seen = new Set<string>();
  return links.flatMap(({ text, target }) => {
    const resolved = keyOf(target);
    if (target === SAME_PAGE || known.has(resolved) || seen.has(resolved)) return [];
    // The two tools do not agree on which address in the text becomes a link. The address itself is text.
    if (isAddress(text)) return [];
    seen.add(resolved);
    return [difference("link", side, text && text !== target ? `${shorten(text, 80)} (${target})` : target, [target])];
  });
}

function isAddress(text: string): boolean {
  return /^(?:https?:\/\/\S+|[^\s@/]+@[^\s@/]+\.[a-z]+)$/i.test(text);
}

/** A link to a file on GitHub without the branch: the live docs name it, and Doxa names the default one. */
function anyBranch(target: string): string {
  return target.replace(/^(github\.com\/[^/]+\/[^/]+)\/(?:blob|tree)\/[^/]+/, "$1/blob").replace(/^(github\.com\/.*)\/README$/i, "$1");
}

function missingImages(page: PageFacts, other: PageFacts, side: "live" | "doxa"): Found[] {
  return [...page.images].flatMap(([key, label]) => (other.images.has(key) || other.icons.has(key) ? [] : [difference("image", side, label, [label.replace(/\.[^.]*$/, "")])]));
}

function missingMedia(live: PageFacts, doxa: PageFacts): Found[] {
  const linked = doxa.links.map(({ target }) => target);
  const missing = live.media.filter((source) => !linked.some((target) => source.includes(target)));
  return missing.slice(doxa.media.length).map((source) => difference("media", "live", source));
}

function difference(kind: DocsImportDifference["kind"], side: DocsImportDifference["side"], detail: string, evidence: readonly string[] = [detail]): Found {
  return { kind, side, detail: shorten(detail, MAX_DETAIL_LENGTH), evidence };
}

function shorten(text: string, length: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > length ? `${line.slice(0, length - 1).trimEnd()}…` : line;
}
