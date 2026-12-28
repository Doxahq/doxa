import { repositoryLink, type SiteLocation } from "./addresses";
import { parseCompiledMdx } from "./compiled-mdx";
import type { MintlifyPageData } from "./manifest";
import { writeMintlifyMdx, type MdxWriterIssue } from "./mdx-writer";
import { pageFile } from "./page-file";
import type { SiteImages } from "./site-images";

export type PageContentResult =
  /** `links`: the root paths that the page links to, without `?` and `#`. */
  | { ok: true; content: string; issues: MdxWriterIssue[]; links: string[] }
  | { ok: false; message: string };

const UNREADABLE: Readonly<Record<"too_large" | "unreadable" | "too_deep", string>> = {
  too_large: "This page is too large to copy.",
  too_deep: "The blocks of this page are nested too deep to copy.",
  unreadable: "Doxa could not read the text of this page.",
};

/** The `.mdx` file of one page: frontmatter and the MDX that the compiled tree gives. */
export function pageContent(page: MintlifyPageData, pageUrl: string, location: SiteLocation, images: SiteImages, navTitle: string | undefined): PageContentResult {
  let body = "";
  let issues: MdxWriterIssue[] = [];
  const links = new Set<string>();
  if (page.compiledSource !== undefined) {
    const tree = parseCompiledMdx(page.compiledSource);
    if (!tree.ok) return { ok: false, message: UNREADABLE[tree.reason] };
    const written = writeMintlifyMdx(tree.nodes, {
      image: (address) => images.token(address, pageUrl) ?? address,
      link: (address) => {
        const link = repositoryLink(address, location);
        const path = pagePath(link, page.href);
        if (path) links.add(path);
        return link;
      },
    });
    body = written.body;
    issues = written.issues;
  }
  return { ok: true, content: pageFile(ownMetadata(page), body, navTitle), issues, links: [...links] };
}

/**
 * The frontmatter of the page file. Mintlify copies the description of an
 * operation into the metadata of its page, but the file of the repository
 * has it only in the spec, where the converter finds it.
 */
function ownMetadata(page: MintlifyPageData): Record<string, unknown> {
  const { description, ...others } = page.metadata;
  const fromSpec = page.openApi?.description;
  return fromSpec !== undefined && typeof description === "string" && description.trim() === fromSpec ? others : page.metadata;
}

/** The page path of a link of the page at `href`: a root path, or a relative one such as `other` or `../a`. Null for other links and for files. */
function pagePath(link: string, href: string): string | null {
  if (/^[a-z][a-z\d+.-]*:|^\/\/|^#/i.test(link)) return null;
  const path = link.replace(/[?#].*$/, "");
  if (!path || /\.[a-z\d]{2,5}$/i.test(path)) return null;
  const resolved = new URL(path, `https://site.invalid${href}`).pathname.replace(/(.)\/+$/, "$1");
  try {
    return decodeURI(resolved);
  } catch {
    return null;
  }
}

const SAFE_PATH = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[\p{L}\p{N}_.~@+-]+(?:\/[\p{L}\p{N}_.~@+-]+){0,30}$/u;

/**
 * The file path of a page without its extension: the file that Mintlify names
 * when it serves the page at its href, else the href. Null for a path that is
 * not safe in a repository.
 */
export function virtualPath(href: string, fileLocation: string | undefined): string | null {
  const path = decodePath(href.replace(/^\/+|\/+$/g, "")) ?? "";
  const fromHref = path || "index";
  const file = fileLocation?.replace(/^\/+/, "").replace(/\.mdx?$/i, "");
  const served = file?.replace(/(?:^|\/)index$/i, "");
  const chosen = file !== undefined && (file === path || served === path) ? file : fromHref;
  return SAFE_PATH.test(chosen) ? chosen : null;
}

function decodePath(path: string): string | null {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}
