import { and, eq, ne } from "drizzle-orm";
import { DOCS_IMPORT_PREVIEW_OWNER_ID } from "@doxahq/contracts/docs-import";
import type { ProjectTeam } from "@doxahq/contracts/teams";
import { createDb, schema } from "@doxahq/db";
import type { Env } from "../env";
import { DocsImportError } from "../services/docs-import/errors";
import { createDocsNamespaceLookup, isHostnameAvailable } from "../services/docs-namespace";
import { ensureSlug } from "../utils/slug";
import type { DocsMutationTransaction } from "./docs-cache-invalidations";
import { withDocsPublicationEffects } from "./docs-cache-mutation";
import type { WrittenVersion } from "./docs";
import { recordPublication } from "./docs-publications";
import { nextDocsVersionNumber } from "./docs-version-numbers";
import { createAvailableSlug } from "./projects";

const { docsImports, docsSites, docsVersions, projects } = schema;

export interface ClaimPreviewInput {
  importId: string;
  userId: string;
  team: ProjectTeam | null;
  name: string;
  /** The repository that the GitHub App reads. Null for a site import. */
  githubRepositoryId: string | null;
  /** When the person confirmed ownership of a site import. Null for a repository. */
  ownershipConfirmedAt: Date | null;
  now: Date;
}

/** The version rows of a preview: staged first, then live when a person claims it. */
export class DocsImportPublicationsRepository {
  private readonly db;

  constructor(private readonly env: Env) {
    this.db = createDb(env);
  }

  /**
   * Records a preview version. Nothing publishes it, so only its own
   * `slug--id` address shows it.
   */
  async stagePreview(
    version: WrittenVersion,
    afterStage: (tx: DocsMutationTransaction) => Promise<void>,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [site] = await tx
        .update(docsSites)
        .set({ hiddenFromSearchEngines: true, previewVisibility: "public", updatedAt: new Date() })
        .where(eq(docsSites.id, version.siteId))
        .returning({ id: docsSites.id });
      if (!site) throw new Error("Docs site not found.");
      await tx.insert(docsVersions).values({
        id: version.versionId,
        siteId: version.siteId,
        versionNumber: await nextDocsVersionNumber(tx, { siteId: version.siteId, channel: "preview" }),
        status: "staged",
        channel: "preview",
        artifactPrefix: version.artifactPrefix,
        manifestPath: version.manifestPath,
        generationStatePrefix: `${version.artifactPrefix}/generation-state`,
      });
      await afterStage(tx);
    });
  }

  /**
   * Gives a preview to a person: the project changes its owner and its
   * address, and the staged version goes live. Several visitors can hold a
   * link to one project, so the project row decides who was first.
   */
  claimPreview(input: ClaimPreviewInput): Promise<{ projectId: string }> {
    return withDocsPublicationEffects(this.db, this.env, async (tx, enqueue, enqueuePrerender) => {
      const { row, project } = await lockClaimable(tx, input);
      const [site] = await tx.select().from(docsSites).where(eq(docsSites.projectId, project.id)).for("update").limit(1);
      if (!site || !row.versionId) throw new DocsImportError("import_expired");

      const namespace = createDocsNamespaceLookup(tx);
      const slug = await createAvailableSlug(
        ensureSlug(input.name, "docs"),
        (candidate) => isHostnameAvailable(namespace, candidate),
        this.env.DOCS_BASE_DOMAIN,
      );
      await tx
        .update(projects)
        .set({ userId: input.userId, teamId: input.team?.id ?? null, name: input.name, slug, updatedAt: input.now })
        .where(eq(projects.id, project.id));
      await tx
        .update(docsVersions)
        .set({
          status: "published",
          channel: "production",
          versionNumber: await nextDocsVersionNumber(tx, { siteId: site.id, channel: "production" }),
        })
        .where(and(eq(docsVersions.id, row.versionId), eq(docsVersions.siteId, site.id)));
      await tx
        .update(docsSites)
        .set({ slug, publishedVersionId: row.versionId, updatedAt: input.now })
        .where(eq(docsSites.id, site.id));
      await recordPublication(tx, {
        siteId: site.id,
        versionId: row.versionId,
        previousVersionId: null,
        kind: "import",
        actorUserId: input.userId,
        branchName: null,
        summary: {},
      });

      await tx
        .update(docsImports)
        .set({
          kind: "project",
          userId: input.userId,
          githubRepositoryId: input.githubRepositoryId,
          ownershipConfirmedAt: input.ownershipConfirmedAt,
          claimedAt: input.now,
          expiresAt: null,
        })
        .where(eq(docsImports.id, row.id));
      // The other links to this project end now. Without the project ID, they
      // cannot read what the new owner does with it.
      await tx
        .update(docsImports)
        .set({ expiresAt: input.now, projectId: null, versionId: null })
        .where(and(eq(docsImports.projectId, project.id), eq(docsImports.kind, "preview"), ne(docsImports.id, row.id)));

      await enqueue({ siteId: site.id });
      await enqueuePrerender({ siteId: site.id, publishedVersionId: row.versionId, reason: "import_publication" });
      return { projectId: project.id };
    });
  }
}

/**
 * Locks the project before the import. People with a link to the same project
 * wait for one lock, so two claims cannot block each other, and the second one
 * finds the project with its new owner.
 */
async function lockClaimable(tx: DocsMutationTransaction, input: ClaimPreviewInput) {
  const [found] = await tx
    .select({ projectId: docsImports.projectId })
    .from(docsImports)
    .where(eq(docsImports.id, input.importId))
    .limit(1);
  const [project] = found?.projectId
    ? await tx
        .select({ id: projects.id, userId: projects.userId })
        .from(projects)
        .where(eq(projects.id, found.projectId))
        .for("update")
        .limit(1)
    : [];
  const [row] = await tx.select().from(docsImports).where(eq(docsImports.id, input.importId)).for("update").limit(1);
  if (!row) throw new DocsImportError("import_expired");
  if (row.claimedAt || row.kind !== "preview") throw new DocsImportError("import_already_claimed");
  if (row.status !== "ready") throw new DocsImportError("import_not_ready");
  if (project && project.userId !== DOCS_IMPORT_PREVIEW_OWNER_ID) throw new DocsImportError("import_already_claimed");
  if (!row.expiresAt || row.expiresAt <= input.now || !project || row.projectId !== project.id) {
    throw new DocsImportError("import_expired");
  }
  return { row, project };
}
