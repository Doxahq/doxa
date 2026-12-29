import type { GenerationExecutionContext } from "@doxahq/contracts";
import { createDb, schema, type DoxaDb } from "@doxahq/db";
import { eq } from "drizzle-orm";
import type { Env } from "../env";
import { DocsImportAdoptionsRepository } from "../repositories/docs-import-adoptions";
import { listSiteLocks } from "../repositories/page-locks";

/**
 * Adds the inputs that a run takes from the site, not from the job: the pages
 * that a person locked, which the worker keeps as published, the
 * hand-written version of a seeded first run, and the adopt rules of an
 * adopted (imported) site.
 */
export async function withRunInputs(
  env: Env,
  context: GenerationExecutionContext | null,
): Promise<GenerationExecutionContext | null> {
  if (!context) return null;

  const db = createDb(env);
  const [locks, seedVersion, adoption] = await Promise.all([
    listSiteLocks(db, context.project.siteId),
    readSeedVersion(db, context.job.id),
    new DocsImportAdoptionsRepository(env).findAdoption(context.project.id),
  ]);

  return {
    ...context,
    pageLocks: { locked: locks.map((lock) => lock.href) },
    seedVersion,
    ...(adoption ? { adoption: { changeScope: adoption.changeScope } } : {}),
  };
}

async function readSeedVersion(
  db: DoxaDb,
  jobId: string,
): Promise<{ id: string; artifactPrefix: string } | null> {
  const [row] = await db
    .select({
      id: schema.docsVersions.id,
      artifactPrefix: schema.docsVersions.artifactPrefix,
    })
    .from(schema.generationJobs)
    .innerJoin(
      schema.docsVersions,
      eq(schema.docsVersions.id, schema.generationJobs.seedVersionId),
    )
    .where(eq(schema.generationJobs.id, jobId))
    .limit(1);

  return row ?? null;
}
