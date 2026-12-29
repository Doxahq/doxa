import {
  type DocsImportDto,
  type DocsImportUrlCheck,
  type ProjectDocsImportDto,
} from "@doxahq/contracts/docs-import";
import type { ProjectTeam } from "@doxahq/contracts/teams";
import type { SiteFetcher } from "@doxahq/docs-import/site";
import type { Env } from "../../env";
import { DocsImportAdoptionsRepository } from "../../repositories/docs-import-adoptions";
import { DocsImportsRepository, type DocsImportRow } from "../../repositories/docs-imports";
import { DocsSearchVisibilityRepository } from "../../repositories/docs-search-visibility";
import { ProjectsRepository } from "../../repositories/projects";
import { deleteProject } from "../project-deletion";
import { assertProjectLimit } from "../project-limit";
import { locksDomain } from "./domain-lock";
import { DocsImportError } from "./errors";
import { readAdoptionDto } from "./import-adoption";
import { captureImportStarted, captureUrlCheckFinished } from "./import-analytics";
import { storedUrlCheck, toDocsImportDto } from "./import-dto";
import { MAX_OLD_URLS, startImportRun } from "./import-run";
import { resolveImportSource, type ImportSource } from "./import-source";
import { COMPARISON_STOPPED_MS, leaseFrom } from "./import-timing";
import { readLiveSite } from "./live-site";
import { startSiteComparison } from "./site-comparison-run";
import { siteFetcherOf } from "./site-fetcher";
import { assertSiteSize, projectNameOf, sourceColumns } from "./source-columns";
import { checkOldUrls, oldUrlPath } from "./url-check";

export interface ImportServiceDeps {
  /** Keeps work alive after the answer (`waitUntil`). */
  defer(work: Promise<unknown>): void;
  /** Reads live docs sites. The default is the site reader Worker. */
  siteFetcher?: SiteFetcher;
}

/** Imports of signed-in people. The caller authorizes each project and team. */
export class ProjectImportsService {
  private readonly imports: DocsImportsRepository;
  private readonly fetcher: SiteFetcher;

  constructor(
    private readonly env: Env,
    private readonly deps: ImportServiceDeps,
  ) {
    this.imports = new DocsImportsRepository(env);
    this.fetcher = deps.siteFetcher ?? siteFetcherOf(env);
  }

  /**
   * Creates the project at once, so the person has a page to wait on. The
   * docs repository does not become the project's repository: it often holds
   * no code.
   */
  async start(input: {
    userId: string;
    team: ProjectTeam | null;
    /** A GitHub link, or the address of a live docs site. */
    link: string;
    name?: string;
    /** True when the person confirmed that they own the docs or may copy them. A site import needs it. */
    confirmOwnership?: boolean;
    entryPoint: "dashboard" | "mcp";
  }): Promise<DocsImportDto> {
    const { userId, team } = input;
    const source = await resolveImportSource(input.link, { client: userId, fetcher: this.fetcher });
    const githubRepositoryId = await this.readableRepositoryId(userId, source, input.confirmOwnership === true);
    assertSiteSize(source);
    await assertProjectLimit(this.env, { userId, team });

    const { project } = await new ProjectsRepository(this.env).createWithoutRepository({
      userId,
      team,
      name: input.name ?? projectNameOf(source),
    });
    try {
      // The old docs are still live, so a search engine must not see both.
      await new DocsSearchVisibilityRepository(this.env).setSearchEngineVisibility(project.id, true);
      const row = await this.imports.create({
        kind: "project",
        projectId: project.id,
        userId,
        githubRepositoryId,
        ...sourceColumns(source),
        ownershipConfirmedAt: source.kind === "site" ? new Date() : null,
        entryPoint: input.entryPoint,
        leaseExpiresAt: leaseFrom(new Date()),
      });
      return await this.begin(row, project.slug);
    } catch (error) {
      await deleteProject(this.env, { userId, projectId: project.id });
      throw error;
    }
  }

  async read(projectId: string): Promise<ProjectDocsImportDto> {
    const [first, sync, adoption] = await Promise.all([
      this.imports.findProjectImport(projectId),
      this.imports.findLatestSync(projectId),
      readAdoptionDto(new DocsImportAdoptionsRepository(this.env), projectId),
    ]);
    return {
      import: first && (await toDocsImportDto(this.env, first)),
      adoption,
      latestSync: sync && (await toDocsImportDto(this.env, sync)),
      domainLocked: first !== null && locksDomain(first.urlCheck),
    };
  }

  /** "Sync again": reads the newest commit, or the live site again, and publishes what changed. */
  async sync(input: { projectId: string; userId: string }): Promise<DocsImportDto> {
    const first = await this.finishedImport(input.projectId);
    // After an adoption Doxa is the source: a sync would copy the old site over the pages.
    if (first.adoptedAt) throw new DocsImportError("import_adopted");
    const isSite = first.sourceKind === "site";
    // The team can have installed the app again since the import.
    const repository = isSite
      ? null
      : ((first.githubRepositoryId ? await this.imports.findReadableRepositoryById(first.githubRepositoryId) : null) ??
        (first.userId ? await this.imports.findReadableRepository({ userId: first.userId, fullName: first.sourceRepository }) : null));
    const row = await this.imports.createSync({
      kind: "sync",
      projectId: input.projectId,
      userId: input.userId,
      githubRepositoryId: repository?.id ?? null,
      sourceKind: first.sourceKind,
      sourceRepository: first.sourceRepository,
      sourceRef: first.sourceRef,
      sourcePath: isSite ? null : (first.sourcePath ?? storedDocsPath(first.report)),
      sourceSiteUrl: isSite ? first.sourceSiteUrl : null,
      sourceTool: isSite ? first.sourceTool : null,
      entryPoint: "dashboard",
      leaseExpiresAt: leaseFrom(new Date()),
    });
    if (!row) throw new DocsImportError("import_in_progress");
    return this.begin(row, first.projectSlug);
  }

  /** Opens each old URL on the published site. Extra URLs stay for the next checks. */
  async checkUrls(input: { projectId: string; userId: string; urls: readonly string[] }): Promise<DocsImportUrlCheck> {
    const first = await this.finishedImport(input.projectId);
    const target = await this.imports.findTarget(input.projectId);
    if (!target) throw new DocsImportError("import_not_ready");
    const { content } = await readLiveSite(this.env, { id: target.projectId, name: target.name });
    const extra = input.urls.map(oldUrlPath).filter((path) => path !== null);
    // The person's own URLs come first, so the limit never drops them.
    const urls = [...new Set([...extra, ...(first.oldUrls ?? [])])].slice(0, MAX_OLD_URLS);
    const urlCheck = checkOldUrls({
      urls,
      pages: content.pages.map(({ href }) => href),
      redirects: content.siteConfig.redirects,
      previous: storedUrlCheck(first.urlCheck),
      now: new Date(),
    });
    await this.imports.setUrlCheck(first.id, { urlCheck, oldUrls: urls });
    captureUrlCheckFinished(this.env, { ...input, urlCheck });
    return urlCheck;
  }

  /** Compares each page of the published site with the live docs. The dashboard reads the counts while it runs. */
  async compareWithSite(input: { projectId: string; siteUrl?: string }): Promise<DocsImportDto> {
    const first = await this.finishedImport(input.projectId);
    // A site import reads its pages from its own address, so the comparison stays on it.
    const siteUrl = first.sourceKind === "site" ? first.sourceSiteUrl : (input.siteUrl ?? first.sourceSiteUrl);
    if (!siteUrl) throw new DocsImportError("docs_site_unreadable", "Enter the address of the live docs.");
    const stoppedBefore = new Date(Date.now() - COMPARISON_STOPPED_MS);
    if (!(await this.imports.requestComparison(first.id, siteUrl, stoppedBefore))) {
      throw new DocsImportError("import_in_progress", "A comparison of this site runs now. Wait until it finishes.");
    }
    this.deps.defer(startSiteComparison(this.env, first.id, true));
    return toDocsImportDto(this.env, { ...first, sourceSiteUrl: siteUrl, comparison: null });
  }

  /** The person goes on although some old URLs open nothing. A later check with more of them asks again. */
  async acceptMissingUrls(projectId: string): Promise<DocsImportUrlCheck> {
    const first = await this.finishedImport(projectId);
    const urlCheck = storedUrlCheck(first.urlCheck);
    if (!urlCheck) throw new DocsImportError("import_not_ready", "Check the old URLs first.");
    const accepted = { ...urlCheck, acceptedAt: new Date().toISOString() };
    await this.imports.setUrlCheck(first.id, { urlCheck: accepted });
    return accepted;
  }

  /**
   * A repository needs the GitHub App of this person: it shows that they may
   * use it. A live site has no such proof, so the person confirms ownership.
   */
  private async readableRepositoryId(userId: string, source: ImportSource, confirmedOwnership: boolean): Promise<string | null> {
    if (source.kind === "site") {
      if (!confirmedOwnership) throw new DocsImportError("ownership_not_confirmed");
      return null;
    }
    const repository = await this.imports.findReadableRepository({ userId, fullName: source.repository });
    if (!repository) throw new DocsImportError("repository_app_required");
    return repository.id;
  }

  private async finishedImport(projectId: string) {
    const first = await this.imports.findProjectImport(projectId);
    if (!first) throw new DocsImportError("import_not_ready", "This project did not start from an import.");
    if (first.status !== "ready") throw new DocsImportError("import_not_ready");
    return first;
  }

  private async begin(row: DocsImportRow, projectSlug: string | null): Promise<DocsImportDto> {
    captureImportStarted(this.env, row);
    const dto = await toDocsImportDto(this.env, { ...row, projectSlug, projectOwnerId: null });
    this.deps.defer(startImportRun(this.env, row.id, true));
    return dto;
  }
}

/** The folder that the first import found, so a sync never moves to another docs folder. */
function storedDocsPath(report: unknown): string | null {
  const docsPath = (report as { docsPath?: unknown } | null)?.docsPath;
  return typeof docsPath === "string" && docsPath ? docsPath : null;
}
