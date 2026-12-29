import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DocsImportChangeScope } from "@doxahq/contracts/docs-import";
import { createDb, schema, type DbEnv } from "@doxahq/db";

const { docsImports, docsSites, docsVersions, projects } = schema;

/**
 * What a docs import means for Doxabot on a project.
 *
 * - `none`: no import made the site.
 * - `not_adopted`: an import made it, and Doxabot would rewrite its pages.
 * - `first_run_pending`: adopted, and no Doxabot run is published yet. The
 *   next production run reads the imported pages as its seed. Pull request
 *   previews wait, because they have no generation baseline to edit.
 * - `adopted`: Doxabot keeps the site up to date with the adopt rules.
 */
export type ProjectImportState = "none" | "not_adopted" | "first_run_pending" | "adopted";

/** Doxabot would rewrite the pages of an imported site that nobody adopted. */
export function importBlocksDoxabot(state: ProjectImportState): boolean {
  return state === "not_adopted";
}

/** True when an import that nobody adopted holds Doxabot back: the check before each Doxabot run. */
export async function isBlockedByImport(env: DbEnv, projectId: string): Promise<boolean> {
  return importBlocksDoxabot(await new DocsImportAdoptionsRepository(env).findImportState(projectId));
}

export interface DocsImportAdoption {
  adoptedAt: Date;
  changeScope: DocsImportChangeScope;
  /** The published version when the site was adopted, the seed of the first run. */
  adoptedVersionId: string | null;
}

/** The adoption record of an imported project: the `adopted_*` and `change_scope` columns of its import of kind `project`. */
export class DocsImportAdoptionsRepository {
  private readonly db: ReturnType<typeof createDb>;

  constructor(env: DbEnv) {
    this.db = createDb(env);
  }

  async findAdoption(projectId: string): Promise<DocsImportAdoption | null> {
    const [row] = await this.db
      .select({ adoptedAt: docsImports.adoptedAt, changeScope: docsImports.changeScope, adoptedVersionId: docsImports.adoptedVersionId })
      .from(docsImports)
      .where(projectImport(projectId))
      .limit(1);
    if (!row?.adoptedAt || !row.changeScope) return null;
    return { adoptedAt: row.adoptedAt, changeScope: row.changeScope, adoptedVersionId: row.adoptedVersionId };
  }

  /**
   * Records the adoption of a finished import. False when the project has no
   * finished import, or when it is adopted already: the update is conditional,
   * so two people who adopt at the same time make one adoption.
   */
  async adopt(input: { projectId: string; userId: string; changeScope: DocsImportChangeScope }): Promise<boolean> {
    const published = this.db
      .select({ id: docsSites.publishedVersionId })
      .from(docsSites)
      .where(eq(docsSites.projectId, input.projectId));
    const rows = await this.db
      .update(docsImports)
      .set({ adoptedAt: new Date(), adoptedBy: input.userId, adoptedVersionId: sql`(${published})`, changeScope: input.changeScope })
      .where(and(projectImport(input.projectId), eq(docsImports.status, "ready"), isNull(docsImports.adoptedAt)))
      .returning({ id: docsImports.id });
    return rows.length > 0;
  }

  /** Takes an adoption back when its first run could not start, so the site stays as it was. */
  async withdraw(projectId: string): Promise<void> {
    await this.db
      .update(docsImports)
      .set({ adoptedAt: null, adoptedBy: null, adoptedVersionId: null, changeScope: null })
      .where(projectImport(projectId));
  }

  /** False when the project is not adopted. */
  async setChangeScope(projectId: string, changeScope: DocsImportChangeScope): Promise<boolean> {
    const rows = await this.db
      .update(docsImports)
      .set({ changeScope })
      .where(and(projectImport(projectId), sql`${docsImports.adoptedAt} IS NOT NULL`))
      .returning({ id: docsImports.id });
    return rows.length > 0;
  }

  async findImportState(projectId: string): Promise<ProjectImportState> {
    const [row] = await this.db
      .select({ state: projectImportStateSql(this.db) })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);
    return row?.state ?? "none";
  }
}

function projectImport(projectId: string) {
  return and(eq(docsImports.projectId, projectId), eq(docsImports.kind, "project"));
}

/**
 * `ProjectImportState` as a column of a query on `projects`. A published
 * version without a source tree hash did not come from a Doxabot run, so an
 * adopted site whose published version has none still waits for its first run.
 */
export function projectImportStateSql(db: Pick<ReturnType<typeof createDb>, "select">): SQL<ProjectImportState> {
  const imported = alias(docsImports, "project_import");
  const site = alias(docsSites, "project_import_site");
  const published = alias(docsVersions, "project_import_published");
  const state = db
    .select({
      state: sql<ProjectImportState>`CASE
        WHEN ${imported.adoptedAt} IS NULL THEN 'not_adopted'
        WHEN ${published.sourceTreeHash} IS NULL THEN 'first_run_pending'
        ELSE 'adopted' END`,
    })
    .from(imported)
    .leftJoin(site, eq(site.projectId, imported.projectId))
    .leftJoin(published, eq(published.id, site.publishedVersionId))
    .where(and(eq(imported.projectId, projects.id), eq(imported.kind, "project")))
    .limit(1);
  return sql<ProjectImportState>`COALESCE((${state}), 'none')`;
}
