import type { DocsImportReport, DocsImportTool } from "@doxahq/contracts/docs-import";

/** What the converter reads. It gets text only, so an image never enters the sandbox. */
export interface ConvertInput {
  /** `owner/name`. */
  repository: string;
  /** Docs folder that the person chose. Null lets the converter find it. */
  path: string | null;
  /** Text files (`isConverterTextFile`) by repository path. */
  files: Record<string, string>;
  /** Size in bytes of each image (`isConverterImageFile`) by repository path. */
  images: Record<string, number>;
  /** Paths of the other files. A link to one of them opens the file on GitHub. */
  otherFiles?: readonly string[];
  /**
   * For files that Doxa read from the live site: the URL path of each page on
   * the old site, by path. It wins over the path that the tool's rules give,
   * so every old URL stays the same.
   */
  pageHrefs?: Readonly<Record<string, string>>;
}

/** A node of `settings/documents*.json`. The list is flat: `depth` gives the nesting. */
export type ConvertedNavNode =
  | { title: string; href: string; icon?: string; depth?: number }
  | { heading: string; icon?: string; depth?: number }
  | { spacer: true };

export interface ConvertedSection {
  /** `default` for the one default section. */
  slug: string;
  label: string;
  nodes: ConvertedNavNode[];
}

export interface ConvertedPage {
  title: string;
  /** Absolute page path on the new site, the same as on the old one. */
  href: string;
  sourcePath: string;
  /**
   * The Doxa MDX source with frontmatter. It passes the renderer's parser. An
   * uploaded image is written as `importedImageUrl(index)`.
   */
  content: string;
}

export interface ConvertedImage {
  /** File in the repository. For a drawing in a page, a made-up path that names it. */
  sourcePath: string;
  /** The SVG text of a drawing that a page holds itself, such as the icon of a card. It has no file. */
  content?: string;
}

export interface ConvertedRedirect {
  from: string;
  to: string;
}

export interface ConvertedBranding {
  name: string;
  description?: string;
  /** Hex color, `#0a7bff`. */
  primaryColor?: string;
  /** Hex color for dark mode. */
  primaryColorDark?: string;
  /** Repository paths. */
  logoLight?: string;
  logoDark?: string;
  favicon?: string;
}

export interface ConvertedLink {
  label: string;
  href: string;
  newTab?: boolean;
}

/** The links around the pages, in the shape of the Doxa site settings. */
export interface ConvertedSiteLinks {
  navbar: { links: ConvertedLink[]; cta?: ConvertedLink; github?: string };
  footer: {
    groups: { title: string; links: ConvertedLink[] }[];
    socials: Partial<Record<"x" | "github" | "linkedin" | "discord" | "youtube", string>>;
  };
}

export interface ConvertedSite {
  tool: DocsImportTool;
  sections: ConvertedSection[];
  pages: ConvertedPage[];
  /** Images that the pages use. The index is the one in `importedImageUrl`. */
  images: ConvertedImage[];
  redirects: ConvertedRedirect[];
  /** The page that the site root shows, when it is not `/`. */
  homePage?: string;
  branding: ConvertedBranding;
  /** Missing when the source has no navbar or footer in its files, as with GitBook. */
  links?: ConvertedSiteLinks;
  /** Every URL path that the old site answered: each page and each redirect. */
  oldUrls: string[];
  report: DocsImportReport;
}

export type ConvertResult =
  | { ok: true; site: ConvertedSite }
  | { ok: false; code: "docs_not_found" | "docs_tool_unsupported"; message: string };

const IMAGE_URL_PREFIX = "/__doxa-import-image/";

/** The placeholder URL of an image, until the import job stored the file and knows its name. */
export function importedImageUrl(index: number): string {
  return `${IMAGE_URL_PREFIX}${index}`;
}

/** Replaces each placeholder URL in a page. `resolve` returns the stored URL. */
export function replaceImportedImageUrls(content: string, resolve: (index: number) => string): string {
  return content.replace(/\/__doxa-import-image\/(\d+)/g, (_match, index: string) => resolve(Number(index)));
}

/**
 * Text files that the converter needs: pages, the config files and API specs.
 * The config files of other docs tools are only for the error message.
 */
export function isConverterTextFile(path: string): boolean {
  if (isIgnoredPath(path)) return false;
  return (
    /\.(mdx?|ya?ml|json|jsx|tsx)$/i.test(path) ||
    /(^|\/)(\.mintignore|book\.toml|conf\.py|(docusaurus|theme)\.config\.[cm]?[jt]s|\.vitepress\/config\.[cm]?[jt]s)$/i.test(path)
  );
}

export function isConverterImageFile(path: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg|ico)$/i.test(path) && !isIgnoredPath(path);
}

function isIgnoredPath(path: string): boolean {
  return /(^|\/)(node_modules|\.git|\.github|dist|vendor)\//.test(path) || /(^|\/)(package-lock|pnpm-lock)\./.test(path);
}
