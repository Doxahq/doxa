/**
 * The address of one GitBook space, such as `https://docs.example.com/guides/`.
 * A GitBook site can hold several spaces (sections, versions, languages), each
 * below its own path.
 */
export class SpaceAddress {
  readonly origin: string;
  /** With a slash at both ends: `/guides/`, or `/` for a space at the root. */
  readonly basePath: string;

  constructor(origin: string, basePath: string) {
    this.origin = origin;
    this.basePath = `/${basePath.replace(/^\/+|\/+$/g, "")}/`.replace(/^\/\/$/, "/");
  }

  get url(): string {
    return `${this.origin}${this.basePath}`;
  }

  /** The address of a file in the space, such as `llms.txt`. */
  file(path: string): string {
    return `${this.url}${path}`;
  }

  /**
   * The live path of `url` below the space, without slashes and without the
   * `.md` ending: `guides/install`, or "" for the space root. Null outside the space.
   */
  pathOf(url: URL): string | null {
    if (url.origin !== this.origin) return null;
    const path = url.pathname.endsWith("/") ? url.pathname : `${url.pathname}/`;
    if (!path.startsWith(this.basePath)) return null;
    return path.slice(this.basePath.length).replace(/\/+$/, "").replace(/\.md$/i, "");
  }

  contains(url: URL): boolean {
    return this.pathOf(url) !== null;
  }
}

/** Another space of the same site, for the report. */
export interface OtherSpace {
  url: string;
  label?: string;
}

/** A site section, such as "Guides": the address of its default version and language. */
export interface SiteSection {
  space: SpaceAddress;
  title: string;
}

export interface SpaceInfo {
  /** The space of the page. */
  space: SpaceAddress;
  /** The start of the whole site. The index of the default space is the index of the site. */
  site: SpaceAddress;
  /** The sections of the site in the order of the live site. Empty for a site without sections. */
  sections: SiteSection[];
  /** Every other space of the site: other sections and their other versions and languages. */
  others: OtherSpace[];
}

/** Long enough for the fields that this module reads, and short enough for a page of many MB. */
const LINKER = /"linker":\{([^{}]{1,2000})\}/;
/** The map of the site's spaces follows the linker. This much text after it is read for their addresses. */
const SPACES_WINDOW = 300_000;
const MAX_OTHER_SPACES = 200;
/** The list of the site sections, which the section tabs of the page get. */
const SECTION_LIST = /"sections":\{"list":\[/;
const SECTIONS_WINDOW = 100_000;
const MAX_SECTIONS = 50;

/**
 * Reads the space of a GitBook page from the data in its HTML. Pure: no
 * network. The page is untrusted, so only paths below the page's own origin
 * count, and the host that the data names is not used.
 */
export function readSpaceInfo(html: string, pageUrl: URL): SpaceInfo | null {
  // The data stands in strings inside strings, so each quote has some backslashes.
  const text = html.replace(/\\+(?=["/])/g, "");
  const linker = LINKER.exec(text);
  if (!linker) return null;
  const field = (name: string) => new RegExp(`"${name}":"(/[^"]{0,500})"`).exec(linker[1]!)?.[1];
  const spacePath = field("spaceBasePath");
  const sitePath = field("siteBasePath") ?? spacePath;
  if (!spacePath || !sitePath || !isPathBelow(pageUrl.pathname, spacePath) || !isPathBelow(spacePath, sitePath)) return null;
  const space = new SpaceAddress(pageUrl.origin, spacePath);
  const site = new SpaceAddress(pageUrl.origin, sitePath);
  return { space, site, sections: readSections(text, site), others: readOtherSpaces(text.slice(linker.index, linker.index + SPACES_WINDOW), space) };
}

/**
 * The section list holds one object a section, with the address of its
 * default variant. A section group holds its sections as children, in place.
 */
function readSections(text: string, site: SpaceAddress): SiteSection[] {
  const start = SECTION_LIST.exec(text);
  if (!start) return [];
  const list = text.slice(start.index, start.index + SECTIONS_WINDOW).split('"current":')[0]!;
  const sections: SiteSection[] = [];
  const seen = new Set<string>();
  for (const [object] of list.matchAll(/\{"id":"sitesc_[^{}]{0,3000}\}/g)) {
    const title = /"title":"([^"]{0,300})"/.exec(object)?.[1];
    const path = /"url":"(\/[^"]{0,500})"/.exec(object)?.[1];
    if (!path || !/"object":"site-section"/.test(object) || !isPathBelow(path, site.basePath)) continue;
    const space = new SpaceAddress(site.origin, path);
    if (seen.has(space.url)) continue;
    seen.add(space.url);
    sections.push({ space, title: jsonText(title ?? "") });
    if (sections.length >= MAX_SECTIONS) break;
  }
  return sections;
}

function jsonText(value: string): string {
  return value.replace(/\\+u([0-9a-fA-F]{4})/g, (_match, code: string) => String.fromCharCode(Number.parseInt(code, 16))).trim();
}

function readOtherSpaces(spaces: string, own: SpaceAddress): OtherSpace[] {
  const others: OtherSpace[] = [];
  const seen = new Set<string>([own.url]);
  for (const match of spaces.matchAll(/"spaceURL":"(https?:\/\/[^"]{1,500})"(?:,"breadcrumbs":\[((?:\{[^{}]{0,300}\},?){0,6})\])?/g)) {
    let url: URL;
    try {
      url = new URL(match[1]!);
    } catch {
      continue;
    }
    if (url.origin !== own.origin) continue;
    const address = new SpaceAddress(url.origin, url.pathname).url;
    if (seen.has(address)) continue;
    seen.add(address);
    // The breadcrumbs lead from the section group to the section: the last one names the space.
    const label = [...(match[2] ?? "").matchAll(/"label":"([^"]{1,200})"/g)].at(-1)?.[1];
    others.push({ url: address, ...(label ? { label } : {}) });
    if (others.length >= MAX_OTHER_SPACES) break;
  }
  return others;
}

function isPathBelow(path: string, base: string): boolean {
  const withSlash = (value: string) => (value.endsWith("/") ? value : `${value}/`);
  return withSlash(path).startsWith(withSlash(base));
}

/** True for the hosts where GitBook keeps the uploaded files of a space. */
export function isGitbookFileUrl(url: URL, space: SpaceAddress): boolean {
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.origin === space.origin) return true;
  const host = url.hostname.toLowerCase();
  if (/^[a-z0-9-]+\.gitbook\.(?:io|com)$/.test(host) && host !== "www.gitbook.com" && host !== "app.gitbook.com") return true;
  return host === "firebasestorage.googleapis.com" && /^\/v0\/b\/gitbook-[a-z0-9-]+\.appspot\.com\//.test(url.pathname);
}
