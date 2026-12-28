import { DOCS_IMPORT_LIMITS } from "@doxahq/contracts/docs-import";
import { isConverterImageFile, isConverterTextFile } from "@doxahq/docs-import/types";
import { DocsImportError } from "./errors";
import { readTar, TarFormatError, TarTooLargeError } from "./tar-reader";

const MB = 1024 * 1024;
const MAX_PAGE_BYTES = MB;
/** An API spec is the only docs file that is larger than a page. */
const MAX_SPEC_BYTES = 25 * MB;
/** A large PNG or JPEG is fine here: it is compressed before it is stored. */
export const MAX_SOURCE_IMAGE_BYTES = 20 * MB;
/** The converter gets all text at once, so this keeps it inside its memory limit. */
const MAX_TEXT_BYTES = 64 * MB;
/** Only links need these names, so a very large repository can lose some of them. */
const MAX_OTHER_FILES = 50_000;

export interface RepositoryFiles {
  commit: string;
  /** Docs text by repository path. */
  files: Record<string, string>;
  images: Map<string, Uint8Array>;
  /** Paths of the files that Doxa does not read. */
  otherFiles: string[];
}

/**
 * Reads the docs files of a repository archive. The content is not trusted:
 * links are left out, a path cannot leave the repository, and every limit is
 * checked while the archive arrives.
 *
 * `shouldRead` gets the commit before the first file. When it answers false,
 * the download stops and the result is null.
 */
export async function readRepositoryFiles(
  stream: ReadableStream<Uint8Array>,
  shouldRead: (commit: string) => Promise<boolean>,
): Promise<RepositoryFiles | null> {
  // No prototype, so a file named `__proto__` is a file like the others.
  const files: Record<string, string> = Object.create(null) as Record<string, string>;
  const images = new Map<string, Uint8Array>();
  const otherFiles: string[] = [];
  const skip = (path: string) => void (otherFiles.length < MAX_OTHER_FILES && otherFiles.push(path));
  const archive = readTar(stream, { maxBytes: DOCS_IMPORT_LIMITS.maxRepositoryBytes });
  let commit: string | null = null;
  let fileCount = 0;
  let textBytes = 0;

  try {
    for await (const file of archive.files()) {
      if (commit === null) {
        commit = commitOf(archive.commit());
        if (!(await shouldRead(commit))) return null;
      }
      const path = repositoryPath(file.path);
      if (path === null) continue;
      const isText = isConverterTextFile(path);
      if (!isText && !isConverterImageFile(path)) {
        skip(path);
        continue;
      }
      fileCount += 1;
      if (fileCount > DOCS_IMPORT_LIMITS.maxFiles) throw new DocsImportError("too_many_files");

      if (!isText) {
        if (file.size <= MAX_SOURCE_IMAGE_BYTES) images.set(path, await file.read());
        continue;
      }
      if (file.size > (/\.(json|ya?ml)$/i.test(path) ? MAX_SPEC_BYTES : MAX_PAGE_BYTES)) {
        skip(path);
        continue;
      }
      textBytes += file.size;
      if (textBytes > MAX_TEXT_BYTES) throw new DocsImportError("repository_too_large");
      files[path] = new TextDecoder().decode(await file.read());
    }
  } catch (error) {
    if (error instanceof TarTooLargeError) throw new DocsImportError("repository_too_large");
    if (error instanceof TarFormatError) throw new DocsImportError("import_failed", "GitHub sent a damaged archive. Try again.");
    throw error;
  }
  // An empty repository has no file, so nothing asked about its commit.
  if (commit === null) throw new DocsImportError("docs_not_found");
  return { commit, files, images, otherFiles };
}

/** The path in the repository, without the top folder of the archive. Null for an unsafe path. */
function repositoryPath(stored: string): string | null {
  const [, ...segments] = stored.split("/");
  const path = segments.join("/");
  if (!path || path.length > 1_000 || /[\0-\x1f\\]/.test(path)) return null;
  return segments.some((segment) => segment === "" || segment === "." || segment === "..") ? null : path;
}

function commitOf(comment: string | null): string {
  if (comment === null || !/^[0-9a-f]{40,64}$/.test(comment)) {
    throw new DocsImportError("import_failed", "GitHub did not say which commit it sent. Try again.");
  }
  return comment;
}
