import { isRecord, readString } from "../../text";
import { webUrl } from "./addresses";
import { restoreCloudflareEmails } from "./cloudflare-email";

/** What the page data says of the OpenAPI operation of an API page. */
export interface OpenApiReference {
  /** The spec file, as the repository names it: `api-reference/openapi.json`. */
  file?: string;
  /** The description of the operation in the spec. */
  description?: string;
}

/** The page that a Mintlify HTML page holds, with the site data that the reader uses. */
export interface MintlifyPageData {
  /** `{ title, description, icon, href, … }` as the frontmatter of the page gave it. */
  metadata: Record<string, unknown>;
  /** The URL path of the page without the base path: `/essentials/code`. */
  href: string;
  /** `essentials/code.mdx`. */
  fileLocation?: string;
  /** `default` for a page of text. */
  pageType: string;
  /** The compiled MDX. Missing for a page without text, such as an API page. */
  compiledSource?: string;
  /** Set for an API page that Mintlify builds from an OpenAPI file. */
  openApi?: OpenApiReference;
  /** The navigation of the whole site, as the manifest gives it. */
  nav: Record<string, unknown>;
  /** `/docs`, or empty for a site at the root. */
  basePaths: string[];
  /** The `docs.json` of the site, as the config gives it. */
  docsConfig: Record<string, unknown>;
  /** The origin of `<link rel="canonical">`: `https://acme.mintlify.dev`. */
  canonicalOrigin?: string;
}

export type MintlifyPageResult = { ok: true; page: MintlifyPageData } | { ok: false; reason: "not_mintlify" | "unreadable" };

/** Pages are a few MB. Far more is not a page that the reader reads. */
const MAX_HTML_LENGTH = 40_000_000;
const MAX_TEMPLATES = 400;
const MAX_TAG_LENGTH = 400;
const MAX_LINK_TAGS = 400;
/** The `<link>` tags of the head come before the page text. */
const MAX_HEAD_LENGTH = 2_000_000;

/**
 * Reads `<template data-mint="manifest">` and `<template id="mint-config"
 * data-mint="config">` of a Mintlify page. Both hold JSON. The HTML comes
 * from a site, so the scan is bounded and the JSON is checked field by field.
 */
export function readMintlifyPage(html: string): MintlifyPageResult {
  if (html.length > MAX_HTML_LENGTH) return { ok: false, reason: "unreadable" };
  const templates = findTemplates(html, ["manifest", "config"]);
  const manifestText = templates.get("manifest");
  if (manifestText === undefined) return { ok: false, reason: "not_mintlify" };
  const manifest = parseJson(restoreCloudflareEmails(manifestText));
  const config = parseJson(restoreCloudflareEmails(templates.get("config") ?? "{}"));
  if (!isRecord(manifest) || !isRecord(manifest.page)) return { ok: false, reason: "unreadable" };
  const page = manifest.page;
  const metadata = isRecord(page.pageMetadata) ? page.pageMetadata : {};
  const href = readString(metadata.href) ?? (readString(page.slug) ? `/${readString(page.slug)!.replace(/^\/+/, "")}` : undefined);
  if (!href || !href.startsWith("/")) return { ok: false, reason: "unreadable" };
  const mdx = isRecord(page.mdx) && isRecord(page.mdx.mdxSource) ? page.mdx.mdxSource : undefined;
  const compiledSource = typeof mdx?.compiledSource === "string" ? mdx.compiledSource : undefined;
  const fileLocation = readString(page.originalFileLocation);
  const openApi = readOpenApiReference(page.openApiReferenceData);
  const deployment = isRecord(config) && isRecord(config.deployment) ? config.deployment : {};
  const basePaths = [manifest.basePath, deployment.basePath].flatMap((value) => (typeof value === "string" ? [value] : []));
  const canonicalOrigin = findCanonicalOrigin(html);
  return {
    ok: true,
    page: {
      metadata,
      href,
      ...(fileLocation ? { fileLocation } : {}),
      pageType: typeof page.pageType === "string" ? page.pageType : "default",
      ...(compiledSource !== undefined ? { compiledSource } : {}),
      ...(openApi ? { openApi } : {}),
      nav: isRecord(manifest.nav) ? manifest.nav : {},
      basePaths,
      docsConfig: isRecord(config) && isRecord(config.docsConfig) ? config.docsConfig : {},
      ...(canonicalOrigin ? { canonicalOrigin } : {}),
    },
  };
}

/** The origin of the first `<link rel="canonical" href="…">` of the head, when it is a web address. */
function findCanonicalOrigin(html: string): string | undefined {
  const head = html.slice(0, MAX_HEAD_LENGTH);
  let at = 0;
  for (let count = 0; count < MAX_LINK_TAGS; count += 1) {
    const start = head.indexOf("<link", at);
    if (start < 0) return undefined;
    const tagEnd = head.indexOf(">", start);
    if (tagEnd < 0) return undefined;
    at = tagEnd + 1;
    if (tagEnd - start > MAX_TAG_LENGTH * 5) continue;
    const tag = head.slice(start, tagEnd + 1);
    if (!/\srel=["']?canonical["'\s/>]/i.test(tag)) continue;
    const href = /\shref=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const url = webUrl((href?.[1] ?? href?.[2] ?? href?.[3] ?? "").replace(/&amp;/g, "&"));
    return url?.origin;
  }
  return undefined;
}

/** Mintlify puts the file and the operation at the top of the reference data, or in its `data`. */
function readOpenApiReference(value: unknown): OpenApiReference | undefined {
  if (!isRecord(value)) return undefined;
  const layers = isRecord(value.data) ? [value, value.data] : [value];
  const first = (read: (layer: Record<string, unknown>) => string | undefined) => layers.map(read).find((found) => found !== undefined);
  const file = first((layer) => readString(layer.originalFileLocation));
  const description = first((layer) => (isRecord(layer.operation) ? readString(layer.operation.description) : undefined));
  return { ...(file ? { file } : {}), ...(description ? { description } : {}) };
}

/** The text of the first `<template data-mint="…">` of each name. */
function findTemplates(html: string, names: readonly string[]): Map<string, string> {
  const found = new Map<string, string>();
  let at = 0;
  for (let count = 0; count < MAX_TEMPLATES && found.size < names.length; count += 1) {
    const start = html.indexOf("<template", at);
    if (start < 0) break;
    const tagEnd = html.indexOf(">", start);
    if (tagEnd < 0 || tagEnd - start > MAX_TAG_LENGTH) {
      at = start + "<template".length;
      continue;
    }
    const tag = html.slice(start, tagEnd + 1);
    const end = html.indexOf("</template>", tagEnd);
    if (end < 0) break;
    const name = /\sdata-mint=["']?([\w-]+)/.exec(tag)?.[1];
    if (name && names.includes(name) && !found.has(name)) found.set(name, html.slice(tagEnd + 1, end));
    at = end + "</template>".length;
  }
  return found;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
