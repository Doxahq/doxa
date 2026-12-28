import {
  DOCS_IMPORT_LIMITS,
  DOCS_IMPORT_PREVIEW_OWNER_ID,
  type DocsImportReport,
  type DocsImportReportItem,
  type DocsImportUrlCheck,
} from "@doxahq/contracts/docs-import";
import type { ConvertInput } from "@doxahq/docs-import/types";
import type { SiteFetcher } from "@doxahq/docs-import/site";
import type { Env } from "../../env";
import { toSafeErrorLog } from "../../http/error-log";
import { DocsRepository, type WrittenVersion } from "../../repositories/docs";
import type { DocsMutationTransaction } from "../../repositories/docs-cache-invalidations";
import { DocsContentVersionConflictError } from "../../repositories/docs-content";
import { DocsImportPublicationsRepository } from "../../repositories/docs-import-publications";
import {
  DocsImportLeaseLostError,
  DocsImportsRepository,
  type DocsImportLease,
  type DocsImportRow,
  type DocsImportTarget,
  type FinishedDocsImport,
} from "../../repositories/docs-imports";
import { ProjectsRepository } from "../../repositories/projects";
import { captureProjectCreated } from "../project-analytics";
import { deleteProject } from "../project-deletion";
import { docsImportConverter, type DocsImportConverter } from "./converter";
import { describeImportFailure, DocsImportError } from "./errors";
import { captureImportFinished, captureUrlCheckFinished, importVia } from "./import-analytics";
import { storedUrlCheck } from "./import-dto";
import { ImportSlots } from "./import-slots";
import { LEASE_RENEWAL_MS, leaseFrom, MAX_ATTEMPTS, previewExpiryFrom } from "./import-timing";
import { toImportedSite, type ImportedSite } from "./imported-site";
import { readLiveSite } from "./live-site";
import { projectNameFor, siteProjectName } from "./project-name";
import { readRepositoryFiles, type RepositoryFiles } from "./repository-files";
import { repositoryArchiveSource, type OpenRepositoryArchive } from "./repository-source";
import { startSiteComparison } from "./site-comparison-run";
import { siteFetcherOf } from "./site-fetcher";
import { readSiteSource, type SiteSourceFiles } from "./site-source";
import { mergeSync, type SyncMerge } from "./sync-merge";
import { checkOldUrls } from "./url-check";
import { hashSiteContent, writeImportVersion } from "./version-files";

/** One import can hold a few hundred MB, so a process runs one at a time. */
const slots = new ImportSlots(1);
/** How often a sync merges again when the team publishes at the same time. */
const MAX_PUBLISH_TRIES = 3;
/** Enough for each page and redirect of a site at its limits. */
export const MAX_OLD_URLS = 20_000;

export interface DocsImportRunDeps {
  openArchive: OpenRepositoryArchive;
  /** Reads a live docs site, for an import whose source is the site. */
  siteFetcher: SiteFetcher;
  converter: DocsImportConverter;
  now: () => Date;
}

/**
 * Runs one import, now or when this process has room, and compares the result
 * with the live site when the import has one. It never rejects because of the
 * import. The import of a signed-in person is urgent, so visitors who
 * make previews cannot hold it back.
 */
export async function startImportRun(env: Env, importId: string, isUrgent = false): Promise<void> {
  const run = () =>
    new DocsImportRun(env, {
      openArchive: repositoryArchiveSource(env),
      siteFetcher: siteFetcherOf(env),
      converter: docsImportConverter(env),
      now: () => new Date(),
    }).run(importId);
  await slots.run(importId, run, isUrgent);
  // It has its own slot, because a large site takes minutes.
  await startSiteComparison(env, importId, isUrgent);
}

interface LoadedSite {
  commit: string;
  site: Awaited<ReturnType<DocsImportConverter["convert"]>> & { ok: true };
  images: Map<string, Uint8Array>;
}

export class DocsImportRun {
  private readonly imports: DocsImportsRepository;

  constructor(
    private readonly env: Env,
    private readonly deps: DocsImportRunDeps,
  ) {
    this.imports = new DocsImportsRepository(env);
  }

  async run(importId: string): Promise<void> {
    const now = this.deps.now();
    const acquired = await this.imports.acquire(importId, now, leaseFrom(now));
    if (!acquired) return;
    const { row, lease } = acquired;
    const renewal = setInterval(() => {
      // A failed renewal is no reason to stop: the lease is longer than two of them.
      void this.imports.extendLease(lease, leaseFrom(this.deps.now())).catch(() => undefined);
    }, LEASE_RENEWAL_MS);
    try {
      if (lease.attempt > MAX_ATTEMPTS) throw new DocsImportError("import_failed");
      await this.runKind(row, lease);
    } catch (error) {
      if (!(error instanceof DocsImportLeaseLostError)) await this.fail(row, lease, error);
    } finally {
      clearInterval(renewal);
    }
  }

  private runKind(row: DocsImportRow, lease: DocsImportLease): Promise<void> {
    switch (row.kind) {
      case "project":
        return this.runProject(row, lease);
      case "preview":
        return this.runPreview(row, lease);
      case "sync":
        return this.runSync(row, lease);
    }
  }

  private async runProject(row: DocsImportRow, lease: DocsImportLease): Promise<void> {
    const target = await this.targetOf(row);
    const { commit, site, images } = await this.load(row);
    const imported = await toImportedSite(this.env, target, site.site, images);
    const result = await this.firstResult(target, commit, imported);
    const version = await writeImportVersion(this.env, target, imported.content, null);
    await new DocsRepository(this.env).publishWrittenVersion({
      ...version,
      expectedPublishedVersionId: null,
      kind: "import",
      reason: "import_publication",
      actorUserId: row.userId,
      summary: {},
      afterPublish: (tx) =>
        this.imports.finish(tx, { lease, result: { ...result, versionId: version.versionId }, now: this.deps.now() }),
    });
    if (row.userId) {
      captureProjectCreated(this.env, {
        userId: row.userId,
        projectId: target.projectId,
        source: "import",
        via: importVia(row),
      });
    }
    this.captureReady(row, result);
  }

  private async runPreview(row: DocsImportRow, lease: DocsImportLease): Promise<void> {
    const loaded = await this.load(row, async (commit) => {
      const now = this.deps.now();
      const decision = await this.imports.decidePreviewCommit({ lease, row, commit, now, expiresAt: previewExpiryFrom(now) });
      return decision === "convert";
    });
    if (!loaded) return;
    const { commit, site, images } = loaded;
    // The project comes after the conversion, so a repository without docs makes none.
    const target = row.projectId ? await this.targetOf(row) : await this.createPreviewProject(row, lease);
    const imported = await toImportedSite(this.env, target, site.site, images);
    const result = await this.firstResult(target, commit, imported);
    const version = await writeImportVersion(this.env, target, imported.content, null);
    await new DocsImportPublicationsRepository(this.env).stagePreview(version, (tx) => {
      const now = this.deps.now();
      return this.imports.finishPreview(tx, {
        lease,
        row,
        result: { ...result, versionId: version.versionId },
        now,
        expiresAt: previewExpiryFrom(now),
      });
    });
  }

  private async runSync(row: DocsImportRow, lease: DocsImportLease): Promise<void> {
    const target = await this.targetOf(row);
    const base = await this.imports.findSyncBase(target.projectId);
    if (!base?.fileHashes) throw new DocsImportError("import_not_ready");
    const { commit, site, images } = await this.load(row);
    const next = await toImportedSite(this.env, target, site.site, images);

    for (let tries = 1; ; tries++) {
      const live = await readLiveSite(this.env, { id: target.projectId, name: target.name });
      const merge = await mergeSync(base.fileHashes, live, next.content);
      const first = await this.imports.findProjectImport(target.projectId);
      const result = this.syncResult({ target, commit, next, merge, first });
      const finish = async (tx: DocsMutationTransaction, versionId: string | null) => {
        await this.imports.finish(tx, { lease, result: { ...result, versionId }, now: this.deps.now() });
        // The first import holds the check that decides about the domain.
        if (first) {
          await this.imports.setUrlCheck(first.id, { urlCheck: result.urlCheck, oldUrls: result.oldUrls }, tx);
        }
      };
      if (!merge.content) {
        await this.imports.transaction((tx) => finish(tx, null));
      } else {
        const version = await writeImportVersion(this.env, { ...target, slug: live.slug }, merge.content, {
          basePrefix: live.artifactPrefix,
          paths: merge.keptAssetPaths,
        });
        if (!(await this.publishSync(row, live.versionId, version, merge, finish))) {
          if (tries < MAX_PUBLISH_TRIES) continue;
          throw new DocsImportError("import_failed", "The site changed while the sync ran. Try again.");
        }
      }
      this.captureReady(row, result);
      return;
    }
  }

  /** False when the team published another version since the merge. */
  private async publishSync(
    row: DocsImportRow,
    expectedPublishedVersionId: string,
    version: WrittenVersion,
    merge: SyncMerge,
    finish: (tx: DocsMutationTransaction, versionId: string) => Promise<void>,
  ): Promise<boolean> {
    try {
      await new DocsRepository(this.env).publishWrittenVersion({
        ...version,
        expectedPublishedVersionId,
        kind: "import",
        reason: "import_publication",
        actorUserId: row.userId,
        summary: { changedPageCount: merge.changes.added + merge.changes.updated + merge.changes.removed },
        afterPublish: (tx) => finish(tx, version.versionId),
      });
      return true;
    } catch (error) {
      if (error instanceof DocsContentVersionConflictError) return false;
      throw error;
    }
  }

  private syncResult(input: {
    target: DocsImportTarget;
    commit: string;
    next: ImportedSite;
    merge: SyncMerge;
    first: DocsImportRow | null;
  }): FinishedDocsImport {
    const { target, commit, next, merge, first } = input;
    // The old site can drop a page that people still have a link to.
    const oldUrls = [...new Set([...(first?.oldUrls ?? []), ...next.oldUrls])].slice(0, MAX_OLD_URLS);
    return {
      versionId: null,
      projectId: target.projectId,
      sourceCommit: commit,
      sourceTool: next.report.tool,
      report: { ...next.report, keptPages: merge.keptPages, changes: merge.changes },
      fileHashes: merge.fileHashes,
      oldUrls,
      urlCheck: this.checkUrls(oldUrls, merge, storedUrlCheck(first?.urlCheck)),
    };
  }

  private async firstResult(target: DocsImportTarget, commit: string, imported: ImportedSite): Promise<FinishedDocsImport> {
    const { content, report } = imported;
    const oldUrls = imported.oldUrls.slice(0, MAX_OLD_URLS);
    return {
      versionId: null,
      projectId: target.projectId,
      sourceCommit: commit,
      sourceTool: report.tool,
      report,
      fileHashes: await hashSiteContent(content),
      oldUrls,
      urlCheck: this.checkUrls(oldUrls, content, null),
    };
  }

  private checkUrls(
    urls: readonly string[],
    site: Pick<SyncMerge, "siteConfig" | "pages">,
    previous: DocsImportUrlCheck | null,
  ): DocsImportUrlCheck {
    return checkOldUrls({
      urls,
      pages: site.pages.map(({ href }) => href),
      redirects: site.siteConfig.redirects,
      previous,
      now: this.deps.now(),
    });
  }

  private load(row: DocsImportRow): Promise<LoadedSite>;
  private load(row: DocsImportRow, shouldRead: (commit: string) => Promise<boolean>): Promise<LoadedSite | null>;
  private async load(
    row: DocsImportRow,
    shouldRead: (commit: string) => Promise<boolean> = async () => true,
  ): Promise<LoadedSite | null> {
    const files = row.sourceKind === "site" ? await this.readSite(row, shouldRead) : await this.readRepository(row, shouldRead);
    if (!files) return null;
    const input: ConvertInput = {
      repository: row.sourceRepository,
      path: row.sourcePath,
      files: files.files,
      images: Object.fromEntries([...files.images].map(([path, bytes]) => [path, bytes.byteLength])),
      otherFiles: files.otherFiles,
      ...(isSiteFiles(files) ? { pageHrefs: files.pageHrefs } : {}),
    };
    const site = await this.deps.converter.convert(input);
    if (!site.ok) throw new DocsImportError(site.code, site.message);
    if (isSiteFiles(files) && files.skipped.length > 0) site.site.report = withSkipped(site.site.report, files.skipped);
    return { commit: files.commit, site, images: files.images };
  }

  /** The published site, read through the site reader Worker. A preview reads fewer pages. */
  private async readSite(row: DocsImportRow, shouldRead: (commit: string) => Promise<boolean>): Promise<SiteSourceFiles | null> {
    if (!row.sourceSiteUrl || !row.sourceTool) throw new DocsImportError("import_failed");
    const maxPages = row.kind === "preview" ? DOCS_IMPORT_LIMITS.previewSitePages : DOCS_IMPORT_LIMITS.maxSitePages;
    const files = await readSiteSource({ startUrl: row.sourceSiteUrl, tool: row.sourceTool, fetcher: this.deps.siteFetcher, limits: { maxPages } });
    return (await shouldRead(files.commit)) ? files : null;
  }

  private async readRepository(row: DocsImportRow, shouldRead: (commit: string) => Promise<boolean>): Promise<RepositoryFiles | null> {
    const installed = row.githubRepositoryId
      ? await this.imports.findReadableRepositoryById(row.githubRepositoryId)
      : null;
    try {
      const archive = await this.deps.openArchive({ repository: row.sourceRepository, ref: row.sourceRef, installed });
      try {
        return await readRepositoryFiles(archive.stream, shouldRead);
      } finally {
        archive.close();
      }
    } catch (error) {
      if (installed || !(error instanceof DocsImportError) || error.code !== "repository_not_found") throw error;
      // A project import had access when it began, so the person must give it back.
      throw row.kind === "preview" ? error : new DocsImportError("repository_app_required");
    }
  }

  private async targetOf(row: DocsImportRow): Promise<DocsImportTarget> {
    const target = row.projectId ? await this.imports.findTarget(row.projectId) : null;
    if (!target) throw new DocsImportLeaseLostError();
    return target;
  }

  private async createPreviewProject(row: DocsImportRow, lease: DocsImportLease): Promise<DocsImportTarget> {
    const { project, siteId } = await new ProjectsRepository(this.env).createWithoutRepository({
      userId: DOCS_IMPORT_PREVIEW_OWNER_ID,
      name: row.sourceKind === "site" ? siteProjectName(row) : projectNameFor(row.sourceRepository),
      // The address is the only thing that protects a preview, so it must not be guessable.
      slug: `import-${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`,
      team: null,
    });
    await this.imports.attachProject(lease, project.id);
    // `fail` deletes the project of this row.
    row.projectId = project.id;
    return { projectId: project.id, siteId, slug: project.slug, name: project.name };
  }

  private captureReady(row: DocsImportRow, result: FinishedDocsImport): void {
    captureImportFinished(this.env, row, {
      projectId: result.projectId,
      tool: result.sourceTool,
      pageCount: result.report.pageCount,
      now: this.deps.now(),
    });
    captureUrlCheckFinished(this.env, { userId: row.userId, projectId: result.projectId, urlCheck: result.urlCheck });
  }

  private async fail(row: DocsImportRow, lease: DocsImportLease, cause: unknown): Promise<void> {
    if (!(cause instanceof DocsImportError)) console.error("A docs import failed.", toSafeErrorLog(cause));
    const failure = describeImportFailure(cause);
    // A project whose first import failed has no page, so nobody can use it.
    const keepProject = row.kind === "sync";
    const now = this.deps.now();
    if (!(await this.imports.fail({ lease, error: failure, keepProject, now }))) return;
    captureImportFinished(this.env, row, { projectId: keepProject ? row.projectId : null, errorCode: failure.code, now });
    const ownerId = row.kind === "preview" ? DOCS_IMPORT_PREVIEW_OWNER_ID : row.userId;
    if (!keepProject && row.projectId && ownerId) {
      await deleteProject(this.env, { userId: ownerId, projectId: row.projectId });
    }
  }
}

function isSiteFiles(files: RepositoryFiles | SiteSourceFiles): files is SiteSourceFiles {
  return "pageHrefs" in files;
}

/** The parts that the site reader could not copy go to the report, so nothing is left out in silence. */
function withSkipped(report: DocsImportReport, skipped: readonly DocsImportReportItem[]): DocsImportReport {
  const items = [...skipped, ...report.skipped.items].slice(0, DOCS_IMPORT_LIMITS.maxReportItems);
  return { ...report, skipped: { count: report.skipped.count + skipped.length, items } };
}
