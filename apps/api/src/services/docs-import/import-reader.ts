import type { DocsImportDto } from "@doxahq/contracts/docs-import";
import type { Env } from "../../env";
import { DocsImportsRepository } from "../../repositories/docs-imports";
import { toDocsImportDto } from "./import-dto";

/**
 * An import that this person asked for, also after a failure removed its
 * project. Another person's import reads as absent.
 */
export async function findOwnImport(env: Env, input: { id: string; userId: string }): Promise<DocsImportDto | null> {
  const row = await new DocsImportsRepository(env).findForUser(input);
  return row && row.kind !== "preview" ? toDocsImportDto(env, row) : null;
}
