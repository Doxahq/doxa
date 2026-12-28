import { and, asc, count, desc, eq, exists, gt, gte, inArray, isNotNull, isNull, lt, ne, notExists, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  DOCS_IMPORT_PREVIEW_OWNER_ID,
  type DocsImportComparison,
  type DocsImportErrorCode,
  type DocsImportReport,
  type DocsImportUrlCheck,
} from "@doxahq/contracts/docs-import";
import { createDb, schema, type DbEnv } from "@doxahq/db";
import type { DocsMutationTransaction } from "./docs-cache-invalidations";

const { docsImports, docsSites, docsVersions, githubInstallations, githubRepositories, projects } = schema;

export type DocsImportRow = typeof docsImports.$inferSelect;
export type NewDocsImport = typeof docsImports.$inferInsert;

/** An import with the slug of its project, which its site address needs. */
export interface DocsImportRecord extends DocsImportRow {
  projectSlug: string | null;
  projectOwnerId: string | null;
}

/** The site that an import writes to. */
export interface DocsImportTarget {
  projectId: string;
  siteId: string;
  slug: string;
  name: string;
}

/** A repository that the GitHub App of one user can read now. */
export interface ReadableRepository {
  id: string;
  fullName: string;
  externalId: string;
  installationExternalId: string;
}

/** One run of an import. `attempt` tells it from an older run of the same row. */
export interface DocsImportLease {
  id: string;
  attempt: number;
}

export interface FinishedDocsImport {
  versionId: string | null;
  projectId: string;
  sourceCommit: string;
  sourceTool: "gitbook" | "mintlify";
  report: DocsImportReport;
  fileHashes: Record<string, string>;
  oldUrls: string[];
  urlCheck: DocsImportUrlCheck;
}

export interface PreviewLimits {
  since: Date;
  perClient: number;
  total: number;
}

/** What a run does with the commit that it found. */
export type PreviewCommitDecision =
  /** No other preview has this commit: convert it. */
  | "convert"
  /** Another import made this preview already. This row shows it now. */
  | "reused"
  /** Another import converts this commit now. It finishes this row too. */
  | "shared";

/** This run no longer owns its row: another run took it, or the project is gone. */
export class DocsImportLeaseLostError extends Error {
  constructor() {
    super("The import run lost its lease.");
    this.name = "DocsImportLeaseLostError";
  }
}

const OPEN: DocsImportRow["status"][] = ["queued", "running"];

export class DocsImportsRepository {
  private readonly db;

  constructor(env: DbEnv) {
    this.db = createDb(env);
  }

  async create(row: NewDocsImport): Promise<DocsImportRow> {
    const [created] = await this.db.insert(docsImports).values(row).returning();
    if (!created) throw new Error("The import could not be stored.");
    return created;
  }

  /** Null when the project already has an open sync. */
  async createSync(row: NewDocsImport & { projectId: string }): Promise<DocsImportRow | null> {
    const [created] = await this.db.insert(docsImports).values({ ...row, kind: "sync" }).onConflictDoNothing().returning();
    return created ?? null;
  }

  /** Null when a limit is reached. One lock makes the counts and the insert one step. */
  createPreviewWithinLimits(row: NewDocsImport, limits: PreviewLimits): Promise<DocsImportRow | null> {
    return this.db.transaction(async (tx) => {
      await lock(tx, "docs-import-previews");
      const recent = and(isNotNull(docsImports.previewTokenHash), gte(docsImports.createdAt, limits.since));
      const [all] = await tx.select({ value: count() }).from(docsImports).where(recent);
      if ((all?.value ?? 0) >= limits.total) return null;
      if (row.clientIpKey) {
        const [own] = await tx
          .select({ value: count() })
          .from(docsImports)
          .where(and(recent, eq(docsImports.clientIpKey, row.clientIpKey)));
        if ((own?.value ?? 0) >= limits.perClient) return null;
      }
      const [created] = await tx.insert(docsImports).values(row).returning();
      return created ?? null;
    });
  }

  find(id: string): Promise<DocsImportRecord | null> {
    return this.findOne(eq(docsImports.id, id));
  }

  /** The caller must have asked for the import: another user's import reads as absent. */
  findForUser(input: { id: string; userId: string }): Promise<DocsImportRecord | null> {
    return this.findOne(and(eq(docsImports.id, input.id), eq(docsImports.userId, input.userId)));
  }

  findByTokenHash(hash: string): Promise<DocsImportRecord | null> {
    return this.findOne(eq(docsImports.previewTokenHash, hash));
  }

  /** The import that made the project, also while it runs. */
  findProjectImport(projectId: string): Promise<DocsImportRecord | null> {
    return this.findOne(and(eq(docsImports.projectId, projectId), eq(docsImports.kind, "project")));
  }

  /** The finished import that made the project, for the lock of its domains. */
  findFinishedImport(projectId: string): Promise<DocsImportRecord | null> {
    return this.findOne(
      and(eq(docsImports.projectId, projectId), eq(docsImports.status, "ready"), ne(docsImports.kind, "sync")),
    );
  }

  findLatestSync(projectId: string): Promise<DocsImportRecord | null> {
    return this.findOne(and(eq(docsImports.projectId, projectId), eq(docsImports.kind, "sync")));
  }

  /** The newest import whose files are the base of the next sync. */
  findSyncBase(projectId: string): Promise<DocsImportRecord | null> {
    return this.findOne(
      and(eq(docsImports.projectId, projectId), eq(docsImports.status, "ready"), isNotNull(docsImports.fileHashes)),
    );
  }

  async findTarget(projectId: string): Promise<DocsImportTarget | null> {
    const [row] = await this.db
      .select({ projectId: projects.id, siteId: docsSites.id, slug: docsSites.slug, name: projects.name })
      .from(projects)
      .innerJoin(docsSites, eq(docsSites.projectId, projects.id))
      .where(eq(projects.id, projectId))
      .limit(1);
    return row ?? null;
  }

  /** Only a repository that GitHub still gives to an active installation of this user. */
  async findReadableRepository(input: { userId: string; fullName: string }): Promise<ReadableRepository | null> {
    const [row] = await this.db
      .select(readableRepositoryColumns)
      .from(githubRepositories)
      .innerJoin(githubInstallations, eq(githubRepositories.installationId, githubInstallations.id))
      .where(
        and(
          eq(sql`lower(${githubRepositories.fullName})`, input.fullName.toLowerCase()),
          eq(githubInstallations.userId, input.userId),
          readableNow(),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async findReadableRepositoryById(id: string): Promise<ReadableRepository | null> {
    const [row] = await this.db
      .select(readableRepositoryColumns)
      .from(githubRepositories)
      .innerJoin(githubInstallations, eq(githubRepositories.installationId, githubInstallations.id))
      .where(and(eq(githubRepositories.id, id), readableNow()))
      .limit(1);
    return row ?? null;
  }

  /**
   * Takes a queued import, or a running one whose lease ended. Null when it
   * is taken or finished, so two processes never run one import together.
   */
  async acquire(id: string, now: Date, leaseExpiresAt: Date): Promise<{ row: DocsImportRow; lease: DocsImportLease } | null> {
    const [row] = await this.db
      .update(docsImports)
      .set({ status: "running", leaseExpiresAt, attempts: sql`${docsImports.attempts} + 1` })
      .where(
        and(
          eq(docsImports.id, id),
          or(eq(docsImports.status, "queued"), and(eq(docsImports.status, "running"), lt(docsImports.leaseExpiresAt, now))),
        ),
      )
      .returning();
    return row ? { row, lease: { id: row.id, attempt: row.attempts } } : null;
  }

  /** False when another run has the import. */
  async extendLease(lease: DocsImportLease, leaseExpiresAt: Date): Promise<boolean> {
    const rows = await this.db
      .update(docsImports)
      .set({ leaseExpiresAt })
      .where(heldBy(lease))
      .returning({ id: docsImports.id });
    return rows.length > 0;
  }

  /** Records the project that a preview run made, so a second attempt uses the same one. */
  async attachProject(lease: DocsImportLease, projectId: string): Promise<void> {
    const rows = await this.db
      .update(docsImports)
      .set({ projectId })
      .where(heldBy(lease))
      .returning({ id: docsImports.id });
    if (rows.length === 0) throw new DocsImportLeaseLostError();
  }

  /**
   * Compares the commit of a preview with the other previews of the same
   * folder. The lock keeps two runs of one commit from missing each other.
   */
  decidePreviewCommit(input: {
    lease: DocsImportLease;
    row: DocsImportRow;
    commit: string;
    now: Date;
    expiresAt: Date;
  }): Promise<PreviewCommitDecision> {
    const { lease, row, commit, now } = input;
    return this.db.transaction(async (tx) => {
      await lock(tx, previewSourceLock(row, commit));
      const sameSource = and(previewsOfSource(row, commit), ne(docsImports.id, row.id));
      const [ready] = await tx
        .select()
        .from(docsImports)
        .where(
          and(
            sameSource,
            eq(docsImports.status, "ready"),
            gt(docsImports.expiresAt, now),
            isNotNull(docsImports.projectId),
            isNotNull(docsImports.versionId),
          ),
        )
        .orderBy(desc(docsImports.expiresAt))
        .limit(1);
      if (ready) {
        await updateHeld(tx, lease, {
          ...sharedResult(ready),
          // It can still run. Then its next step writes to this row too.
          comparison: ready.sourceSiteUrl === row.sourceSiteUrl ? ready.comparison : null,
          status: "ready",
          finishedAt: now,
          expiresAt: input.expiresAt,
          leaseExpiresAt: null,
        });
        return "reused";
      }
      const [running] = await tx
        .select({ id: docsImports.id })
        .from(docsImports)
        .where(and(sameSource, eq(docsImports.status, "running"), gt(docsImports.leaseExpiresAt, now)))
        .limit(1);
      if (running) {
        // The cron looks at this row again when its lease ends. The wait is
        // not an attempt, so it does not use one.
        await updateHeld(tx, lease, { status: "queued", sourceCommit: commit, attempts: lease.attempt - 1 });
        return "shared";
      }
      await updateHeld(tx, lease, { sourceCommit: commit });
      return "convert";
    });
  }

  /** Ends a preview, and every visitor's row that waits for the same commit. */
  async finishPreview(
    tx: DocsMutationTransaction,
    input: { lease: DocsImportLease; row: DocsImportRow; result: FinishedDocsImport; now: Date; expiresAt: Date },
  ): Promise<void> {
    const { lease, row, result, now, expiresAt } = input;
    await lock(tx, previewSourceLock(row, result.sourceCommit));
    const ended = { ...result, status: "ready" as const, finishedAt: now, expiresAt, leaseExpiresAt: null };
    await updateHeld(tx, lease, ended);
    await tx
      .update(docsImports)
      .set(ended)
      .where(and(previewsOfSource(row, result.sourceCommit), eq(docsImports.status, "queued"), isNull(docsImports.projectId)));
  }

  async finish(
    tx: DocsMutationTransaction,
    input: { lease: DocsImportLease; result: FinishedDocsImport; now: Date },
  ): Promise<void> {
    await updateHeld(tx, input.lease, {
      ...input.result,
      status: "ready",
      finishedAt: input.now,
      leaseExpiresAt: null,
    });
  }

  transaction(work: (tx: DocsMutationTransaction) => Promise<void>): Promise<void> {
    return this.db.transaction(work);
  }

  /**
   * Ends an import with an error. It lets go of a project that never got a
   * page, because the row must stay readable after that project is deleted.
   */
  async fail(input: {
    lease: DocsImportLease;
    error: { code: DocsImportErrorCode; message: string };
    keepProject: boolean;
    now: Date;
  }): Promise<boolean> {
    const rows = await this.db
      .update(docsImports)
      .set({
        status: "failed",
        errorCode: input.error.code,
        errorMessage: input.error.message,
        finishedAt: input.now,
        leaseExpiresAt: null,
        ...(input.keepProject ? {} : { projectId: null, versionId: null }),
      })
      .where(heldBy(input.lease))
      .returning({ id: docsImports.id });
    return rows.length > 0;
  }

  /** Imports that a stopped process left open, oldest first. */
  async listInterrupted(now: Date, limit: number): Promise<string[]> {
    const rows = await this.db
      .select({ id: docsImports.id })
      .from(docsImports)
      .where(and(inArray(docsImports.status, OPEN), lt(docsImports.leaseExpiresAt, now)))
      .orderBy(asc(docsImports.createdAt))
      .limit(limit);
    return rows.map(({ id }) => id);
  }

  /** Preview projects that no visitor can open any more. */
  async listExpiredPreviewProjects(now: Date, limit: number): Promise<string[]> {
    const live = this.db
      .select({ id: docsImports.id })
      .from(docsImports)
      .where(
        and(
          eq(docsImports.projectId, projects.id),
          or(inArray(docsImports.status, OPEN), gt(docsImports.expiresAt, now)),
        ),
      );
    const rows = await this.db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.userId, DOCS_IMPORT_PREVIEW_OWNER_ID),
          // A run creates its project a moment before it records it.
          lt(projects.createdAt, new Date(now.getTime() - 60 * 60 * 1000)),
          notExists(live),
        ),
      )
      .limit(limit);
    return rows.map(({ id }) => id);
  }

  /** Lets go of a preview project, so the rows still answer "expired" after its delete. */
  async detachPreviews(projectId: string): Promise<void> {
    await this.db
      .update(docsImports)
      .set({ projectId: null, versionId: null })
      .where(and(eq(docsImports.projectId, projectId), eq(docsImports.kind, "preview")));
  }

  /** Removes the rows of old previews, with the client address in them. */
  async deletePreviewsBefore(cutoff: Date): Promise<void> {
    await this.db
      .delete(docsImports)
      .where(and(eq(docsImports.kind, "preview"), isNull(docsImports.projectId), lt(docsImports.createdAt, cutoff)));
  }

  /** Extra old URLs of a person join the stored ones, so each later check has them. */
  async setUrlCheck(
    id: string,
    input: { urlCheck: DocsImportUrlCheck; oldUrls?: string[] },
    executor: Pick<DocsMutationTransaction, "update"> = this.db,
  ): Promise<void> {
    await executor.update(docsImports).set(input).where(eq(docsImports.id, id));
  }

  /** The files of the version that an import wrote, also when nobody published it. */
  async findVersionFiles(versionId: string): Promise<{ artifactPrefix: string } | null> {
    const [row] = await this.db
      .select({ artifactPrefix: docsVersions.artifactPrefix })
      .from(docsVersions)
      .where(eq(docsVersions.id, versionId))
      .limit(1);
    return row ?? null;
  }

  /** Lets a new comparison start. False while one runs: `stoppedBefore` tells a running one from a dead one. */
  async requestComparison(id: string, siteUrl: string, stoppedBefore: Date): Promise<boolean> {
    const rows = await this.db
      .update(docsImports)
      .set({ sourceSiteUrl: siteUrl, comparison: null })
      .where(
        and(
          eq(docsImports.id, id),
          or(
            isNull(docsImports.comparison),
            ne(comparisonField("status"), "running"),
            lt(comparisonField("updatedAt"), stoppedBefore.toISOString()),
          ),
        ),
      )
      .returning({ id: docsImports.id });
    return rows.length > 0;
  }

  /**
   * Shows the comparison that another visitor's import of the same version
   * and the same live site has. Its next steps then write to this row too.
   */
  async shareComparison(row: DocsImportRow): Promise<boolean> {
    if (row.kind !== "preview" || !row.versionId || !row.sourceSiteUrl) return false;
    const [other] = await this.db
      .select({ comparison: docsImports.comparison })
      .from(docsImports)
      .where(and(comparedWith(row), ne(docsImports.id, row.id), isNotNull(docsImports.comparison)))
      .limit(1);
    if (!other) return false;
    const rows = await this.db
      .update(docsImports)
      .set({ comparison: other.comparison })
      .where(and(eq(docsImports.id, row.id), isNull(docsImports.comparison)))
      .returning({ id: docsImports.id });
    return rows.length > 0;
  }

  /** Takes a comparison that waits. False when another process has it. */
  async beginComparison(row: DocsImportRow, comparison: DocsImportComparison): Promise<boolean> {
    const rows = await this.db
      .update(docsImports)
      .set({ comparison })
      .where(and(comparedWith(row), eq(docsImports.status, "ready"), isNull(docsImports.comparison)))
      .returning({ id: docsImports.id });
    return rows.some(({ id }) => id === row.id);
  }

  /** Stores the counts so far. False when a person started a new comparison, or the import is gone. */
  async saveComparison(row: DocsImportRow, comparison: DocsImportComparison): Promise<boolean> {
    const rows = await this.db
      .update(docsImports)
      .set({ comparison })
      .where(and(comparedWith(row), eq(comparisonField("startedAt"), comparison.startedAt)))
      .returning({ id: docsImports.id });
    return rows.length > 0;
  }

  /** Imports whose comparison never started: their process stopped, or they share the preview of another import. */
  async listWaitingComparisons(now: Date, limit: number): Promise<string[]> {
    const rows = await this.db
      .select({ id: docsImports.id })
      .from(docsImports)
      .where(
        and(
          eq(docsImports.status, "ready"),
          isNotNull(docsImports.sourceSiteUrl),
          isNull(docsImports.comparison),
          isNotNull(docsImports.projectId),
          or(eq(docsImports.kind, "project"), gt(docsImports.expiresAt, now)),
        ),
      )
      .orderBy(asc(docsImports.createdAt))
      .limit(limit);
    return rows.map(({ id }) => id);
  }

  /** Also true while the first import runs. A failed one has no project. */
  async isImported(projectId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: docsImports.id })
      .from(docsImports)
      .where(and(eq(docsImports.projectId, projectId), eq(docsImports.kind, "project")))
      .limit(1);
    return Boolean(row);
  }

  private async findOne(where: ReturnType<typeof and>): Promise<DocsImportRecord | null> {
    const [row] = await this.db
      .select({ row: docsImports, projectSlug: docsSites.slug, projectOwnerId: projects.userId })
      .from(docsImports)
      .leftJoin(projects, eq(projects.id, docsImports.projectId))
      .leftJoin(docsSites, eq(docsSites.projectId, docsImports.projectId))
      .where(where)
      .orderBy(desc(docsImports.createdAt))
      .limit(1);
    return row ? { ...row.row, projectSlug: row.projectSlug, projectOwnerId: row.projectOwnerId } : null;
  }
}

const readableRepositoryColumns = {
  id: githubRepositories.id,
  fullName: githubRepositories.fullName,
  externalId: githubRepositories.githubRepoId,
  installationExternalId: githubInstallations.installationId,
};

function readableNow() {
  return and(eq(githubInstallations.status, "active"), isNull(githubRepositories.disconnectedAt));
}

/** `isImported` as a column of a query on `projects`. */
export function importedProjectSql(db: Pick<ReturnType<typeof createDb>, "select">) {
  const imported = alias(docsImports, "project_import");
  return exists(
    db
      .select({ id: imported.id })
      .from(imported)
      .where(and(eq(imported.projectId, projects.id), eq(imported.kind, "project"))),
  ) as SQL<boolean>;
}

function heldBy(lease: DocsImportLease) {
  return and(eq(docsImports.id, lease.id), eq(docsImports.status, "running"), eq(docsImports.attempts, lease.attempt));
}

async function updateHeld(
  tx: DocsMutationTransaction,
  lease: DocsImportLease,
  values: Partial<NewDocsImport>,
): Promise<void> {
  const rows = await tx.update(docsImports).set(values).where(heldBy(lease)).returning({ id: docsImports.id });
  if (rows.length === 0) throw new DocsImportLeaseLostError();
}

function previewsOfSource(row: Pick<DocsImportRow, "sourceRepository" | "sourcePath">, commit: string) {
  return and(
    eq(docsImports.kind, "preview"),
    eq(docsImports.sourceRepository, row.sourceRepository),
    row.sourcePath === null ? isNull(docsImports.sourcePath) : eq(docsImports.sourcePath, row.sourcePath),
    eq(docsImports.sourceCommit, commit),
  );
}

/** This import, and the previews of other visitors that show the same version and the same live site. */
function comparedWith(row: Pick<DocsImportRow, "id" | "versionId" | "sourceSiteUrl">) {
  const own = eq(docsImports.id, row.id);
  if (!row.versionId || !row.sourceSiteUrl) return own;
  return or(own, and(eq(docsImports.versionId, row.versionId), eq(docsImports.sourceSiteUrl, row.sourceSiteUrl)));
}

function comparisonField(name: "status" | "startedAt" | "updatedAt") {
  return sql<string>`${docsImports.comparison}->>${sql.raw(`'${name}'`)}`;
}

function sharedResult(row: DocsImportRow): Partial<NewDocsImport> {
  const { projectId, versionId, sourceCommit, sourceTool, report, fileHashes, oldUrls, urlCheck } = row;
  return { projectId, versionId, sourceCommit, sourceTool, report, fileHashes, oldUrls, urlCheck };
}

function previewSourceLock(row: Pick<DocsImportRow, "sourceRepository" | "sourcePath">, commit: string): string {
  return `docs-import:${row.sourceRepository}:${row.sourcePath ?? ""}:${commit}`;
}

async function lock(tx: DocsMutationTransaction, key: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
}
