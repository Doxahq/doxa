/** The dotted path segments of docs pages: `v1.2`, `node.js`. No `..`. */
const DOTTED_PAGE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_~-]*(?:\.[A-Za-z0-9_~-]+)+$/;
/** `v1.2` or `release-1.0-beta`, but not `logo.png`, `node.js` or `a.7z`. */
const VERSION_ENDING = /\.\d+(?:[-_~][A-Za-z0-9_~-]*)?$/;

/**
 * Whether every dot in a decoded path is one that only a page has. A file
 * name has its extension at the end, so there only a version number counts.
 * The renderer still answers a page such as `/guides/node.js`, without the
 * shared caches.
 */
export function hasOnlyPageDots(pathname: string): boolean {
  const segments = pathname.split("/").filter(Boolean);
  return segments.every(
    (segment, index) =>
      !segment.includes(".") ||
      (DOTTED_PAGE_SEGMENT.test(segment) &&
        (index < segments.length - 1 || VERSION_ENDING.test(segment))),
  );
}
