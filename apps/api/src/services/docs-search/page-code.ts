import {
  extractSearchCode,
  manifestPathForPrefix,
  normalizeHref,
  parseDocsManifestText,
} from "@doxahq/docs-engine";
import type { RuntimeSearchDocument } from "@doxahq/docs-search/contracts";

import { mapWithConcurrency } from "../../utils/concurrency";
import { abortable } from "./abortable";

/** Page reads in flight while one index builds. */
const PAGE_READ_CONCURRENCY = 8;

type ReadArtifact = (key: string) => Promise<string | null>;

/**
 * Adds the text of each page's code blocks to its search document, for the
 * remote index that the docs chat searches. `search/index.json` holds no code
 * (its shape is frozen by the artifact compatibility gate), so the code comes
 * from the page sources of the same version.
 *
 * Code only improves the chat's recall. A manifest or a page that cannot be
 * read leaves its documents as they are, and the index still builds.
 */
export async function withPageCode(
  documents: readonly RuntimeSearchDocument[],
  artifactPrefix: string,
  read: ReadArtifact,
  signal: AbortSignal,
): Promise<RuntimeSearchDocument[]> {
  const sourcePaths = await readSourcePaths(artifactPrefix, read, signal);
  if (sourcePaths.size === 0) return [...documents];

  return mapWithConcurrency(documents, PAGE_READ_CONCURRENCY, async (document) => {
    const sourcePath = sourcePaths.get(normalizeHref(document.slug));
    if (!sourcePath || signal.aborted) return document;
    const content = await abortable(read(`${artifactPrefix}/${sourcePath}`), signal).catch(() => null);
    const code = content ? extractSearchCode(content) : "";
    return code ? { ...document, code } : document;
  });
}

/** Page href to source path, from the version's manifest. Empty when it cannot be read. */
async function readSourcePaths(
  artifactPrefix: string,
  read: ReadArtifact,
  signal: AbortSignal,
): Promise<Map<string, string>> {
  const raw = await abortable(read(manifestPathForPrefix(artifactPrefix)), signal).catch(() => null);
  const parsed = raw ? parseDocsManifestText(raw) : null;
  if (!parsed?.ok) return new Map();
  return new Map(parsed.manifest.pages.map((page) => [normalizeHref(page.href), page.sourcePath]));
}
