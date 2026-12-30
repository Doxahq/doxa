import { DOCS_CONTENT_MAX_PAGE_BYTES } from "@doxahq/contracts";

import { EMPTY_SCOPE, PageConverter, type Scope, type SiteContext } from "./blocks/page-converter";
import { doxaColor } from "./blocks/styles";
import { writeFrontmatter } from "./frontmatter";
import { component, inlineComponent, text, type MdNode } from "./markdown/nodes";
import { parseLoose, parseMdx } from "./markdown/parse";
import { toFlow } from "./markdown/normalize";
import { prepareSource } from "./markdown/prepare";
import { codeFence, stringifyBlocks } from "./markdown/stringify";
import { parseProblem, writeGuardedBlocks } from "./mdx-guard";
import { operationProse, playgroundUrl, renderOperation } from "./openapi/render";
import { WEBHOOK_METHOD, type ApiOperation } from "./openapi/spec";
import type { PagePlan } from "./site-plan";
import type { DocsImportTool } from "@doxahq/contracts/docs-import";
import { utf8Length } from "./text";
import type { ConvertedPage } from "./types";

/** Longer text of an operation is prose of the page, not its description. */
const MAX_DESCRIPTION = 300;

/** Source nodes of a page or of a description. It never throws. */
export function parseSource(source: string, tool: DocsImportTool): { nodes: MdNode[]; hasMath: boolean } {
  const isMdx = tool === "mintlify";
  const prepared = prepareSource(source, { inlineDollarMath: isMdx });
  if (isMdx) {
    try {
      return { nodes: parseMdx(prepared.source), hasMath: prepared.hasMath };
    } catch {
      // Mintlify also shows pages with an unclosed tag or a stray brace.
    }
  }
  return { nodes: parseLoose(prepared.source, { liquid: !isMdx, mdx: isMdx }), hasMath: prepared.hasMath };
}

export function writePage(site: SiteContext, page: PagePlan, scope: Scope = EMPTY_SCOPE): ConvertedPage {
  const converter = new PageConverter(site, page, scope);
  const operation = page.operation ? site.specs.find(page.operation) : null;
  let blocks: MdNode[];
  try {
    blocks = pageBlocks(site, page, converter, operation);
  } catch {
    converter.check("page", "Doxa could not convert this page, so it shows the source text.");
    return { title: page.title, href: page.href, sourcePath: page.sourcePath, content: writeHead(page, null) + codeFence(page.body, "md") };
  }
  const head = writeHead(page, operation);
  const body = writeGuardedBlocks(blocks, () => converter.check("invalid block", "Doxa could not read a block of this page, so it shows the text only."));
  return { title: page.title, href: page.href, sourcePath: page.sourcePath, content: `${head}\n${withinLimit(body, blocks, head, converter)}` };
}

function pageBlocks(site: SiteContext, page: PagePlan, converter: PageConverter, operation: ApiOperation | null): MdNode[] {
  const { nodes, hasMath } = parseSource(page.body, site.plan.tool);
  if (hasMath) converter.check("$$", "Doxa does not draw formulas, so they show as LaTeX source.");
  const cover = page.cover ? converter.convertImage(page.cover, "", undefined, { width: "100%" }) : [];
  const blocks = [...toFlow(tagLine(page, converter)), ...toFlow(cover), ...converter.convertPage(nodes)];
  if (!page.operation) return blocks;
  if (operation) {
    const { description } = operation;
    const isProse = description !== undefined && (ownDescription(page, operation) !== undefined || !isShort(description)) && page.body.trim() === "";
    const prose = isProse ? converter.convertFlow(site.parse(description)) : [];
    return [...operationProse(operation), ...prose, ...blocks, ...renderOperation(operation, site.parse, converter)];
  }
  const { method, path, server } = page.operation;
  return [component("ApiEndpoint", { method, path, baseUrl: playgroundUrl(server) }), ...blocks];
}

function tagLine({ tags = [] }: PagePlan, converter: PageConverter): MdNode[] {
  return tags.flatMap(({ label, color, icon }, index) => [
    ...(index > 0 ? [text(" ")] : []),
    inlineComponent("Badge", { color: doxaColor(color), icon: converter.icon(icon) }, [text(label)]),
  ]);
}

function writeHead(page: PagePlan, operation: ApiOperation | null): string {
  const description = ownDescription(page, operation) ?? (operation?.description && isShort(operation.description) ? operation.description : undefined);
  const { title, icon, keywords, layout, operation: reference } = page;
  return writeFrontmatter({
    title,
    ...(description ? { description } : {}),
    ...(icon ? { icon } : {}),
    ...(keywords ? { keywords } : {}),
    ...(layout && !reference ? { layout } : {}),
    // A webhook page is a page of text with an endpoint block: `apiMethod` names only methods that a reader can call.
    ...(reference && reference.method !== WEBHOOK_METHOD ? { apiMethod: reference.method, apiPath: operation?.path ?? reference.path } : {}),
  });
}

/**
 * The description that the page gives in its own words. Mintlify copies the
 * description of an operation into its page, so the same text is the spec's.
 */
function ownDescription(page: PagePlan, operation: ApiOperation | null): string | undefined {
  const { description } = page;
  return description !== undefined && description.trim() === operation?.description?.trim() ? undefined : description;
}

function isShort(description: string): boolean {
  return description.length <= MAX_DESCRIPTION && !/\n|[`*[\]<{|]/.test(description.trim());
}

/** Cuts a page that is larger than Doxa can store, between two blocks. */
function withinLimit(body: string, blocks: readonly MdNode[], head: string, converter: PageConverter): string {
  const limit = DOCS_CONTENT_MAX_PAGE_BYTES - utf8Length(head) - 1;
  if (body.length * 3 <= limit || utf8Length(body) <= limit) return body;
  converter.check("page size", "The page is larger than 512 KB, so its end was cut off.");
  let kept = "";
  let size = 0;
  for (const block of blocks) {
    const written = `${stringifyBlocks([block])}\n`;
    size += utf8Length(written);
    if (size > limit) break;
    // A block that only the guard could write is not in the cut page.
    if (parseProblem(written) === null) kept += written;
  }
  return `${kept.trimEnd()}\n`;
}
