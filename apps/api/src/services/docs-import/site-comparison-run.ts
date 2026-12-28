import {
  DOCS_IMPORT_LIMITS,
  type DocsImportComparison,
  type DocsImportDifference,
} from "@doxahq/contracts/docs-import";
import { pageUrl, type SiteAddress } from "@doxahq/docs-import/site-address";
import type { Env } from "../../env";
import { toSafeErrorLog } from "../../http/error-log";
import { DocsImportsRepository, type DocsImportRecord } from "../../repositories/docs-imports";
import { mapWithConcurrency } from "../../utils/concurrency";
import { answeredAddress, possibleAddresses } from "./docs-address";
import { ImportSlots } from "./import-slots";
import { COMPARISON_BUDGET_MS } from "./import-timing";
import type { LivePage } from "./live-page-fetch";
import { readVersionContent, readLiveSite } from "./live-site";
import { readLivePaths } from "./live-sitemap";
import { docsPageComparer, type DocsPageComparer } from "./page-comparer";
import { livePageReader, siteFetcherOf } from "./site-fetcher";
import { checkOldUrls } from "./url-check";

/** Small, so the HTML of one step never takes much memory, and the counts move. */
const PAGES_PER_STEP = 16;
/** HTML that the comparer gets at once, so a step of large pages stays inside its memory limit. */
const MAX_COMPARED_CHARACTERS = 16 * 1024 * 1024;
/** Gentle for a docs site: the site reader Worker waits when the site asks it to slow down. */
const FETCH_CONCURRENCY = 4;

/** One comparison reads a whole site, so a process runs one at a time. */
const slots = new ImportSlots(1);

export interface SiteComparisonDeps {
  fetchPage: (url: string) => Promise<LivePage>;
  comparer: DocsPageComparer;
  now: () => Date;
}

/** Compares a finished import with its live site, when it has one. It never rejects because of the comparison. */
export function startSiteComparison(env: Env, importId: string, isUrgent = false): Promise<void> {
  const run = () =>
    new SiteComparisonRun(env, {
      fetchPage: livePageReader(siteFetcherOf(env)),
      comparer: docsPageComparer(env),
      now: () => new Date(),
    }).run(importId);
  return slots.run(importId, run, isUrgent);
}

interface ComparedPage {
  href: string;
  content: string;
}

type UnreadableReason = DocsImportComparison["unreadablePages"][number]["reason"];
type PageResult = { page: ComparedPage; liveUrl: string } & (
  /** `answeredUrl` is the address after the redirects of the live site. */
  | { answeredUrl: string; differences: DocsImportDifference[] }
  | { unreadable: UnreadableReason }
);

/** A sentence for a person, instead of a result. */
class ComparisonStopped extends Error {}

export class SiteComparisonRun {
  private readonly imports: DocsImportsRepository;

  constructor(
    private readonly env: Env,
    private readonly deps: SiteComparisonDeps,
  ) {
    this.imports = new DocsImportsRepository(env);
  }

  async run(importId: string): Promise<void> {
    const row = await this.imports.find(importId);
    if (!row?.sourceSiteUrl || row.status !== "ready" || row.comparison) return;
    if (await this.imports.shareComparison(row)) return;
    const comparison = this.newComparison(row.sourceSiteUrl);
    if (!(await this.imports.beginComparison(row, comparison))) return;
    try {
      await this.compare(row, row.sourceSiteUrl, comparison);
    } catch (error) {
      const isKnown = error instanceof ComparisonStopped;
      if (!isKnown) console.error("A docs comparison failed.", toSafeErrorLog(error));
      comparison.status = "failed";
      comparison.message = isKnown ? error.message : "The comparison stopped because of an error on our side. Start it again.";
      await this.save(row, comparison, { isFinished: true });
    }
  }

  private async compare(row: DocsImportRecord, siteUrl: string, comparison: DocsImportComparison): Promise<void> {
    const deadline = this.deps.now().getTime() + COMPARISON_BUDGET_MS;
    const { pages, siteConfig } = await this.readDoxaSite(row);
    const redirects = Object.fromEntries((siteConfig.redirects ?? []).map(({ from, to }) => [from, to]));
    const compared = row.kind === "preview" ? pages.slice(0, DOCS_IMPORT_LIMITS.previewComparedPages) : pages;
    comparison.pageCount = pages.length;

    const site = await this.findAddress(siteUrl, pages, redirects);
    comparison.siteUrl = pageUrl(site, "/");
    if (!(await this.save(row, comparison))) return;

    for (let start = 0; start < compared.length; start += PAGES_PER_STEP) {
      if (this.deps.now().getTime() > deadline) {
        comparison.message = "The live site answers slowly, so Doxa did not compare all pages.";
        break;
      }
      const step = compared.slice(start, start + PAGES_PER_STEP);
      for (const result of await this.comparePages(site, redirects, step)) addResult(comparison, result);
      if (!(await this.save(row, comparison))) return;
    }
    if (compared.length < pages.length) {
      comparison.message ??= `A preview compares the first ${compared.length} pages. Keep the site to compare all of them.`;
    }
    comparison.onlyLive = await this.findOnlyLive(site, pages, siteConfig.redirects);
    comparison.status = "ready";
    await this.save(row, comparison, { isFinished: true });
  }

  /** The version that visitors see: the staged one of a preview, else the published one. */
  private async readDoxaSite(row: DocsImportRecord) {
    if (row.kind !== "preview" && row.projectId) {
      return (await readLiveSite(this.env, { id: row.projectId, name: row.projectSlug ?? "" })).content;
    }
    const version = row.versionId ? await this.imports.findVersionFiles(row.versionId) : null;
    if (!version) throw new ComparisonStopped("The preview ended.");
    return readVersionContent(this.env, { artifactPrefix: version.artifactPrefix, projectName: row.projectSlug ?? "" });
  }

  /** Tries a few pages at each possible start of the docs, and takes the first that shows docs. */
  private async findAddress(
    siteUrl: string,
    pages: readonly ComparedPage[],
    redirects: Record<string, string>,
  ): Promise<SiteAddress> {
    const { host } = new URL(siteUrl);
    if (pages.length === 0) throw new ComparisonStopped("The site has no page to compare.");
    const inner = pages.filter(({ href }) => href !== "/");
    const from = inner.length > 0 ? inner : pages;
    const samples = [...new Set([from[0]!, from[Math.floor(from.length / 2)]!, from.at(-1)!])];
    const reasons = new Set<UnreadableReason>();
    for (const address of possibleAddresses(siteUrl, [...pages.map(({ href }) => href), ...Object.keys(redirects)])) {
      for (const result of await this.comparePages(address, redirects, samples)) {
        if ("differences" in result) return answeredAddress(address, result.page.href, result.answeredUrl);
        reasons.add(result.unreadable);
      }
    }
    if (reasons.has("unknown_design")) {
      throw new ComparisonStopped(`${host} does not show GitBook or Mintlify pages. When the domain opens your Doxa site already, the old pages are gone.`);
    }
    throw new ComparisonStopped(
      reasons.has("not_found")
        ? `Doxa found none of these pages at ${host}. Enter the address of the live docs, with the path before the first page.`
        : `${host} did not answer Doxa. Try again later.`,
    );
  }

  private async comparePages(site: SiteAddress, redirects: Record<string, string>, pages: readonly ComparedPage[]): Promise<PageResult[]> {
    const live = await mapWithConcurrency(pages, FETCH_CONCURRENCY, async (page) => {
      const liveUrl = pageUrl(site, page.href);
      return { page, liveUrl, answer: await this.deps.fetchPage(liveUrl) };
    });
    const readable = live.flatMap(({ page, answer }) => (answer.ok ? [{ liveUrl: answer.url, html: answer.body, source: page.content }] : []));
    const compared: Awaited<ReturnType<DocsPageComparer["compare"]>> = [];
    for (const part of inParts(readable)) compared.push(...(await this.compareStep({ site, redirects, pages: part })));
    let next = 0;
    return live.map(({ page, liveUrl, answer }): PageResult => {
      if (!answer.ok) return { page, liveUrl, unreadable: unreadableReason(answer.status) };
      const differences = compared[next++];
      return differences ? { page, liveUrl, answeredUrl: answer.url, differences } : { page, liveUrl, unreadable: "unknown_design" };
    });
  }

  /** One page can break the comparer. Then only its step counts as unreadable. */
  private async compareStep(input: Parameters<DocsPageComparer["compare"]>[0]) {
    try {
      return await this.deps.comparer.compare(input);
    } catch (error) {
      console.error("A step of a docs comparison failed.", toSafeErrorLog(error));
      return input.pages.map(() => null);
    }
  }

  /** Pages of the live sitemap that neither a page nor a redirect of the new site answers. */
  private async findOnlyLive(
    site: SiteAddress,
    pages: readonly ComparedPage[],
    redirects: Parameters<typeof checkOldUrls>[0]["redirects"],
  ): Promise<DocsImportComparison["onlyLive"]> {
    const paths = await readLivePaths(site, this.deps.fetchPage);
    if (!paths) return null;
    const check = checkOldUrls({ urls: paths, pages: pages.map(({ href }) => href), redirects, previous: null, now: this.deps.now() });
    const missing = check.results.filter(({ result }) => result === "missing").slice(0, DOCS_IMPORT_LIMITS.maxComparedPageItems);
    return { count: check.missingCount, urls: missing.map(({ from }) => pageUrl(site, from)) };
  }

  private newComparison(siteUrl: string): DocsImportComparison {
    const now = this.deps.now().toISOString();
    return {
      status: "running",
      siteUrl,
      startedAt: now,
      updatedAt: now,
      finishedAt: null,
      pageCount: 0,
      matched: 0,
      different: 0,
      unreadable: 0,
      pages: [],
      unreadablePages: [],
      onlyLive: null,
      message: null,
    };
  }

  /** False when this run must stop. */
  private save(row: DocsImportRecord, comparison: DocsImportComparison, { isFinished = false } = {}): Promise<boolean> {
    comparison.updatedAt = this.deps.now().toISOString();
    if (isFinished) comparison.finishedAt = comparison.updatedAt;
    return this.imports.saveComparison(row, comparison);
  }
}

function addResult(comparison: DocsImportComparison, result: PageResult): void {
  const { page, liveUrl } = result;
  const { maxComparedPageItems, maxPageDifferences } = DOCS_IMPORT_LIMITS;
  if ("unreadable" in result) {
    comparison.unreadable += 1;
    if (comparison.unreadablePages.length < maxComparedPageItems) comparison.unreadablePages.push({ href: page.href, liveUrl, reason: result.unreadable });
  } else if (result.differences.length === 0) {
    comparison.matched += 1;
  } else {
    comparison.different += 1;
    if (comparison.pages.length < maxComparedPageItems) {
      comparison.pages.push({
        href: page.href,
        liveUrl,
        differenceCount: result.differences.length,
        differences: result.differences.slice(0, maxPageDifferences),
      });
    }
  }
}

/** The pages in the same order, in parts that the comparer can hold. */
function inParts<T extends { html: string }>(pages: readonly T[]): T[][] {
  const parts: T[][] = [];
  let size = 0;
  for (const page of pages) {
    if (parts.length === 0 || size + page.html.length > MAX_COMPARED_CHARACTERS) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)!.push(page);
    size += page.html.length;
  }
  return parts;
}

function unreadableReason(status: number | null): UnreadableReason {
  return status === 404 || status === 410 ? "not_found" : "no_answer";
}
