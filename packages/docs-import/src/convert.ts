import { AnchorIndex } from "./anchors";
import type { Scope, SiteContext } from "./blocks/page-converter";
import { ImageRegistry } from "./images";
import { LinkResolver } from "./links";
import type { MdNode } from "./markdown/nodes";
import { SpecRegistry } from "./openapi/spec";
import { readPageSource } from "./page-source";
import { parseSource, writePage } from "./page-writer";
import { ImportReport } from "./report";
import { isBelow, Repository } from "./repository";
import type { SitePlan } from "./site-plan";
import { SnippetReader } from "./snippets";
import { findGitbookSpaces, planGitbookSite, type GitbookSpace } from "./sources/gitbook";
import { findMintlifySites, isStaleNavigation, mintlifySpecs, planMintlifySite, type MintlifySite } from "./sources/mintlify";
import { findOtherDocsTool } from "./sources/other-tools";
import type { ConvertedSite, ConvertInput, ConvertResult } from "./types";

type Candidate = { root: string; pageCount: number; file: string } & ({ tool: "gitbook"; space: GitbookSpace } | { tool: "mintlify"; site: MintlifySite });

/** Turns a docs repository into a Doxa site. Pure: no network, no file system, no AI. */
export function convertDocs(input: ConvertInput): ConvertResult {
  try {
    const repository = new Repository(input);
    const path = (input.path ?? "").replace(/^[./]+|\/+$/g, "");
    const candidates = candidatesAt(path, findCandidates(repository), repository);
    const [best, ...others] = candidates;
    if (!best || (isDoubtful(best, repository) && findOtherDocsTool(repository))) return notFound(repository, path);
    const site = convertSite(repository, best, others);
    return site.pages.length > 0 ? { ok: true, site } : notFound(repository, path);
  } catch {
    // A person must get an answer, also for a repository that nobody foresaw.
    return { ok: false, code: "docs_not_found", message: "Doxa could not read the docs in this repository." };
  }
}

function notFound(repository: Repository, path: string): ConvertResult {
  const tool = findOtherDocsTool(repository);
  if (tool) {
    return { ok: false, code: "docs_tool_unsupported", message: `This repository uses ${tool}. Doxa can import docs from GitBook and Mintlify.` };
  }
  const place = path ? `the folder "${path}"` : "this repository";
  return { ok: false, code: "docs_not_found", message: `Doxa found no GitBook or Mintlify docs in ${place}.` };
}

/** True for leftovers of a tool: a GitBook folder without a table of contents, or a Mintlify menu without its pages. */
function isDoubtful(candidate: Candidate, repository: Repository): boolean {
  return candidate.tool === "gitbook" ? candidate.space.summaryPath === undefined : isStaleNavigation(repository, candidate.site);
}

/** The docs of the repository, the ones nearest to its root first. */
function findCandidates(repository: Repository): Candidate[] {
  const candidates: Candidate[] = [
    ...findMintlifySites(repository).map((site): Candidate => ({ tool: "mintlify", site, root: site.root, pageCount: site.pageCount, file: site.configPath })),
    ...findGitbookSpaces(repository).map((space): Candidate => ({
      tool: "gitbook", space, root: space.root, pageCount: space.pageCount, file: space.summaryPath ?? space.configPath ?? space.root,
    })),
  ];
  const depth = (candidate: Candidate) => (candidate.root ? candidate.root.split("/").length : 0);
  const hasMenu = (candidate: Candidate) => candidate.tool === "mintlify" || candidate.space.summaryPath !== undefined;
  return candidates.sort((a, b) => Number(hasMenu(b)) - Number(hasMenu(a)) || depth(a) - depth(b) || b.pageCount - a.pageCount);
}

/** The docs in the folder, or else the nearest docs around it: a link can open a folder of guides. */
function candidatesAt(path: string, candidates: readonly Candidate[], repository: Repository): Candidate[] {
  const inside = candidates.filter((candidate) => matchesPath(candidate, path));
  if (inside.length > 0 || ![...repository.files.keys()].some((file) => isBelow(file, path))) return inside;
  const around = candidates.filter(({ root }) => isBelow(path, root));
  return around.sort((a, b) => b.root.length - a.root.length).slice(0, 1);
}

function matchesPath(candidate: Candidate, path: string): boolean {
  return candidate.root === path || isBelow(candidate.root, path) || candidate.file === path || isBelow(candidate.file, path);
}

function convertSite(repository: Repository, candidate: Candidate, others: readonly Candidate[]): ConvertedSite {
  const report = new ImportReport();
  for (const other of others) {
    report.skipped.add({ sourcePath: other.file, href: null, detail: `${other.pageCount} pages`, message: "These docs have their own menu. Import this folder on its own to get them." });
  }
  const specs = new SpecRegistry(repository, candidate.root, candidate.tool === "mintlify" ? mintlifySpecs(repository, candidate.site) : []);
  const plan = candidate.tool === "mintlify" ? planMintlifySite(repository, candidate.site, specs, report) : planGitbookSite(repository, candidate.space, report);
  const images = new ImageRegistry(repository);
  const links = new LinkResolver({ repository, docsPath: plan.docsPath, pages: plan.pages, redirects: plan.redirects, anchors: new AnchorIndex(), images });
  const snippets = new SnippetReader(repository, plan.docsPath);
  const parse = (source: string): MdNode[] => parseSource(source, plan.tool).nodes;
  const read = new Map<string, { nodes: MdNode[]; scope: Scope } | null>();
  const site: SiteContext = {
    plan, repository, links, images, specs, report, parse,
    readSnippet: (path) => {
      const known = read.get(path);
      if (known !== undefined) return known;
      const source = repository.files.get(path);
      const snippet = source === undefined ? null : readSnippet(source, path);
      read.set(path, snippet);
      return snippet;
    },
  };
  const readSnippet = (source: string, path: string): { nodes: MdNode[]; scope: Scope } => {
    const { body, scope } = snippets.read(readPageSource(source, { keepHeading: () => true }).body, path);
    return { nodes: parse(body), scope };
  };

  const pages = plan.pages.map((page) => {
    if (plan.tool === "gitbook") return writePage(site, page);
    const { body, scope } = snippets.read(page.body, page.sourcePath);
    return writePage(site, { ...page, body }, scope);
  });
  reportMissingSpecs(plan, specs, report);
  return {
    tool: plan.tool,
    sections: plan.sections,
    pages,
    images: images.images,
    redirects: plan.redirects,
    ...(plan.homePage ? { homePage: plan.homePage } : {}),
    branding: plan.branding,
    ...(plan.links ? { links: plan.links } : {}),
    oldUrls: [...new Set([...plan.pages.flatMap((page) => page.oldPaths), ...plan.oldPaths])].sort(),
    report: {
      tool: plan.tool,
      docsPath: plan.docsPath,
      pageCount: pages.length,
      imageCount: images.images.length,
      redirectCount: plan.redirects.length,
      pagesToCheck: report.pagesToCheck.toList(),
      brokenLinks: report.brokenLinks.toList(),
      missingImages: report.missingImages.toList(),
      skipped: report.skipped.toList(),
    },
  };
}

/** One line for all endpoint pages without a spec: the reason is the same for each. */
function reportMissingSpecs(plan: SitePlan, specs: SpecRegistry, report: ImportReport): void {
  const missing = plan.pages.filter((page) => page.operation && !page.operation.server && !specs.find(page.operation));
  if (missing.length === 0) return;
  report.skipped.add({
    sourcePath: missing[0]!.sourcePath,
    href: null,
    detail: `${missing.length} endpoint ${missing.length === 1 ? "page" : "pages"}`,
    message: "Doxa did not find the API spec of these pages. They show the method, the path and their own text.",
  });
}
