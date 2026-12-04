import { withBasePath } from "@/src/lib/base-path";

/** Where the build puts its files (`build.assetsDir` of Vite). */
const BUILD_FILES_PATH = "/assets";

/**
 * The URL of a build file, from its `?url` import.
 *
 * The build is relative (`base: ""` in `vite.config.ts`), so the import is a
 * path on the server and an absolute URL in the browser. The file name is the
 * same in both, and the markup must be too.
 */
export function buildFileUrl(importedUrl: string): string {
  if (import.meta.env.DEV) return importedUrl;
  const fileName = importedUrl.slice(importedUrl.lastIndexOf("/") + 1);
  return withBasePath(`${BUILD_FILES_PATH}/${fileName}`);
}
