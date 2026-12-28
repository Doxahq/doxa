import type { ComparePagesInput, ComparePagesResult } from "@doxahq/docs-import/compare";
import type { Env } from "../../env";

/**
 * Compares live pages with their Doxa pages. The Node origin runs it in a
 * child process without rights (`runtime/node/docs-import`), because the HTML
 * comes from any site.
 */
export interface DocsPageComparer {
  /** Rejects when the comparer crashed or took too long. */
  compare(input: ComparePagesInput): Promise<ComparePagesResult>;
}

/** Local development in a Worker has no child process, so it compares in place. */
const inProcessComparer: DocsPageComparer = {
  async compare(input) {
    const { comparePages } = await import("@doxahq/docs-import/compare");
    return comparePages(input);
  },
};

export function docsPageComparer(env: Pick<Env, "DOCS_IMPORT_COMPARER">): DocsPageComparer {
  return env.DOCS_IMPORT_COMPARER ?? inProcessComparer;
}
