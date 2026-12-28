import type { ConvertInput, ConvertResult } from "@doxahq/docs-import/types";
import type { Env } from "../../env";

/**
 * Turns repository files into a Doxa site. The Node origin runs it in a
 * child process without rights (`runtime/node/docs-import`), because the
 * files come from any repository.
 */
export interface DocsImportConverter {
  /** Rejects when the converter crashed or took too long. */
  convert(input: ConvertInput): Promise<ConvertResult>;
}

/** Local development in a Worker has no child process, so it converts in place. */
const inProcessConverter: DocsImportConverter = {
  async convert(input) {
    const { convertDocs } = await import("@doxahq/docs-import");
    return convertDocs(input);
  },
};

export function docsImportConverter(env: Pick<Env, "DOCS_IMPORT_CONVERTER">): DocsImportConverter {
  return env.DOCS_IMPORT_CONVERTER ?? inProcessConverter;
}
