import {
  DOCS_IMPORT_LIMITS,
  DOCS_IMPORT_PREVIEW_OWNER_ID,
  type CreateDocsImportPreviewInput,
  type CreateDocsImportPreviewResponse,
  type DocsImportDto,
} from "@doxahq/contracts/docs-import";
import type { ProjectTeam } from "@doxahq/contracts/teams";
import type { SiteFetcher } from "@doxahq/docs-import/site";
import type { Env } from "../../env";
import { DocsImportPublicationsRepository } from "../../repositories/docs-import-publications";
import { DocsImportsRepository, type DocsImportRecord } from "../../repositories/docs-imports";
import { captureProjectCreated } from "../project-analytics";
import { assertProjectLimit } from "../project-limit";
import { DocsImportError } from "./errors";
import { captureImportClaimed } from "./import-analytics";
import { toDocsImportDto } from "./import-dto";
import { startImportRun } from "./import-run";
import { resolveImportSource, type ImportSource } from "./import-source";
import { leaseFrom, PREVIEW_LIMIT_WINDOW_MS } from "./import-timing";
import { hashPreviewToken, isPreviewToken, newPreviewToken } from "./preview-token";
import type { ImportServiceDeps } from "./project-imports";
import { projectNameFor, siteProjectName } from "./project-name";
import { siteFetcherOf } from "./site-fetcher";
import { assertSiteSize, sourceColumns } from "./source-columns";

/**
 * Previews of public repositories and live docs sites, for visitors without
 * an account. The token is the only key.
 */
export class ImportPreviewsService {
  private readonly imports: DocsImportsRepository;
  private readonly fetcher: SiteFetcher;

  constructor(
    private readonly env: Env,
    private readonly deps: ImportServiceDeps,
  ) {
    this.imports = new DocsImportsRepository(env);
    this.fetcher = deps.siteFetcher ?? siteFetcherOf(env);
  }

  /** What a pasted link points to, before an import starts. */
  lookup(input: { link: string; clientIpKey: string | null }): Promise<ImportSource> {
    return resolveImportSource(input.link, { client: input.clientIpKey ?? "unknown", fetcher: this.fetcher });
  }

  async start(input: CreateDocsImportPreviewInput & { clientIpKey: string | null }): Promise<CreateDocsImportPreviewResponse> {
    const source = await resolveImportSource(input.repository, { client: input.clientIpKey ?? "unknown", fetcher: this.fetcher });
    // A preview reads fewer pages, so a visitor cannot make Doxa crawl a large site.
    assertSiteSize(source, DOCS_IMPORT_LIMITS.previewSitePages);
    const token = newPreviewToken();
    const now = new Date();
    const row = await this.imports.createPreviewWithinLimits(
      {
        kind: "preview",
        ...sourceColumns(source),
        previewTokenHash: await hashPreviewToken(token),
        clientIpKey: input.clientIpKey,
        entryPoint: input.entryPoint ?? null,
        leaseExpiresAt: leaseFrom(now),
      },
      {
        since: new Date(now.getTime() - PREVIEW_LIMIT_WINDOW_MS),
        perClient: DOCS_IMPORT_LIMITS.previewsPerHour,
        total: DOCS_IMPORT_LIMITS.previewsPerHourTotal,
      },
    );
    if (!row) throw new DocsImportError("preview_limit_reached");
    const dto = await toDocsImportDto(this.env, { ...row, projectSlug: null, projectOwnerId: null });
    this.deps.defer(startImportRun(this.env, row.id));
    return { token, import: dto };
  }

  /** Null for a token that Doxa never made, or whose row is gone. */
  async read(token: string): Promise<DocsImportDto | null> {
    const row = await this.findByToken(token);
    return row && toDocsImportDto(this.env, openPreview(row));
  }

  /**
   * "Keep this site". For a repository, the GitHub App shows that the person
   * can read it, and lets "Sync again" work later. A live site has no such
   * proof, so the person confirms that they own the docs or may copy them.
   */
  async claim(input: {
    token: string;
    userId: string;
    team: ProjectTeam | null;
    name?: string;
    confirmOwnership?: boolean;
  }): Promise<DocsImportDto | null> {
    const { userId, team } = input;
    const found = await this.findByToken(input.token);
    if (!found) return null;
    const row = openPreview(found);
    if (row.status !== "ready") throw new DocsImportError("import_not_ready");
    const owner = await this.claimProof(row, userId, input.confirmOwnership === true);
    await assertProjectLimit(this.env, { userId, team });

    const now = new Date();
    const { projectId } = await new DocsImportPublicationsRepository(this.env).claimPreview({
      importId: row.id,
      userId,
      team,
      name: input.name ?? owner.name,
      githubRepositoryId: owner.githubRepositoryId,
      ownershipConfirmedAt: owner.githubRepositoryId ? null : now,
      now,
    });
    captureProjectCreated(this.env, { userId, projectId, source: "import", via: "web" });
    captureImportClaimed(this.env, { userId, projectId, row });
    const claimed = await this.imports.findForUser({ id: row.id, userId });
    return claimed && toDocsImportDto(this.env, claimed);
  }

  private async claimProof(row: DocsImportRecord, userId: string, confirmedOwnership: boolean): Promise<{ githubRepositoryId: string | null; name: string }> {
    if (row.sourceKind === "site") {
      if (!confirmedOwnership) throw new DocsImportError("ownership_not_confirmed");
      return { githubRepositoryId: null, name: siteProjectName(row) };
    }
    const repository = await this.imports.findReadableRepository({ userId, fullName: row.sourceRepository });
    if (!repository) throw new DocsImportError("repository_app_required");
    return { githubRepositoryId: repository.id, name: projectNameFor(repository.fullName) };
  }

  private async findByToken(token: string): Promise<DocsImportRecord | null> {
    return isPreviewToken(token) ? this.imports.findByTokenHash(await hashPreviewToken(token)) : null;
  }
}

/** Refuses a preview that ended or that belongs to an account now. */
function openPreview(row: DocsImportRecord): DocsImportRecord {
  if (row.claimedAt || row.kind !== "preview") throw new DocsImportError("import_already_claimed");
  const isGone =
    row.status === "ready" &&
    (row.projectOwnerId !== DOCS_IMPORT_PREVIEW_OWNER_ID || !row.expiresAt || row.expiresAt <= new Date());
  if (isGone) throw new DocsImportError("import_expired");
  return row;
}
