import { docsImportUrlCheckSchema } from "@doxahq/contracts/docs-import";
import type { DbEnv } from "@doxahq/db";
import { DocsImportsRepository } from "../../repositories/docs-imports";

/**
 * True while old URLs of an imported site do not resolve, or were not checked.
 * The DNS record of the live docs must not change before that. A project
 * without an import is never locked.
 */
export async function isImportDomainLocked(env: DbEnv, projectId: string): Promise<boolean> {
  const finished = await new DocsImportsRepository(env).findFinishedImport(projectId);
  return finished !== null && locksDomain(finished.urlCheck);
}

/**
 * The rule for one stored URL check. A person can accept the missing URLs. A
 * check that cannot be read counts as no check.
 */
export function locksDomain(urlCheck: unknown): boolean {
  const check = docsImportUrlCheckSchema.pick({ missingCount: true, acceptedAt: true }).safeParse(urlCheck);
  if (!check.success) return true;
  return check.data.missingCount > 0 && check.data.acceptedAt === undefined;
}
