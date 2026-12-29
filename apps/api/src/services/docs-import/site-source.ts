import { DOCS_IMPORT_LIMITS, type DocsImportReportItem, type DocsImportTool } from "@doxahq/contracts/docs-import";
import {
  finishSiteFiles,
  firstFileOfImages,
  readGitbookSite,
  readMintlifySite,
  type SiteBytesResult,
  type SiteFetcher,
  type SiteFiles,
  type SiteReadLimits,
  type SiteReadResult,
} from "@doxahq/docs-import/site";
import { assetBaseName } from "../docs-branches/assets/asset-name";
import { sniffRasterImage, type RasterImageType } from "../site-assets/image-type";
import { DocsImportError } from "./errors";
import { MAX_SOURCE_IMAGE_BYTES, type RepositoryFiles } from "./repository-files";
import { hashContent } from "./version-files";

/** The converter gets all text at once, so this keeps it inside its memory limit, as for a repository. */
const MAX_TEXT_BYTES = 64 * 1024 * 1024;
/** The folder of each image is a hash of its address, so two images with one file name stay apart. */
const IMAGE_FOLDER_LENGTH = 16;

const EXTENSIONS: Readonly<Record<RasterImageType | "image/svg+xml", string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/x-icon": "ico",
  "image/svg+xml": "svg",
};

const READERS: Readonly<Record<DocsImportTool, (startUrl: string, fetcher: SiteFetcher, limits: SiteReadLimits) => Promise<SiteReadResult>>> = {
  gitbook: readGitbookSite,
  mintlify: readMintlifySite,
};

/** A live site, read into the input of the converter. */
export interface SiteSourceFiles extends RepositoryFiles {
  /** The old URL path of each page, by virtual path. */
  pageHrefs: Record<string, string>;
  /** What the reader could not copy, for the report. */
  skipped: DocsImportReportItem[];
}

/**
 * Reads the published site and downloads its images. The "commit" is the
 * SHA-256 of what Doxa read, so a second read of an unchanged site uses the
 * same preview again.
 */
export async function readSiteSource(input: {
  startUrl: string;
  tool: DocsImportTool;
  fetcher: SiteFetcher;
  limits: SiteReadLimits;
}): Promise<SiteSourceFiles> {
  const result = await READERS[input.tool](input.startUrl, input.fetcher, input.limits);
  if (!result.ok) throw new DocsImportError(result.code, result.message);
  const { site } = result;
  if (Object.keys(site.files).length + site.images.length > DOCS_IMPORT_LIMITS.maxFiles) throw new DocsImportError("too_many_files");

  const stored = await downloadImages(site, input.fetcher);
  const files = finishSiteFiles(site, (index) => stored.paths[index] ?? null);
  const textBytes = Object.values(files).reduce((total, text) => total + text.length, 0);
  if (textBytes > MAX_TEXT_BYTES) throw new DocsImportError("site_too_large", "The pages of this site hold more text than Doxa imports at once.");
  return {
    commit: await snapshotHash(files, stored.images),
    files,
    images: stored.images,
    otherFiles: [],
    pageHrefs: site.pageHrefs,
    skipped: [...site.skipped, ...stored.notCopied],
  };
}

interface StoredImages {
  /** The virtual path of each image by its index in `SiteFiles.images`. Missing when it did not download. */
  paths: (string | undefined)[];
  images: Map<string, Uint8Array>;
  /** One item for each image that keeps its old address, with the reason. */
  notCopied: DocsImportReportItem[];
}

type NotCopiedReason = "no_file" | "too_large" | "other_type";

const NOT_COPIED: Readonly<Record<NotCopiedReason, string>> = {
  no_file: "The old site did not send this image, so the page still loads it from there.",
  too_large: `This image is larger than ${MAX_SOURCE_IMAGE_BYTES / (1024 * 1024)} MB, so the page still loads it from the old site.`,
  other_type: "This file is not a PNG, JPEG, WebP, GIF, ICO or SVG image, so the page still loads it from the old site.",
};

/** An image that does not download keeps its old address, and the report says why. */
async function downloadImages(site: SiteFiles, fetcher: SiteFetcher): Promise<StoredImages> {
  const paths: (string | undefined)[] = [];
  const images = new Map<string, Uint8Array>();
  const notCopied: DocsImportReportItem[] = [];
  if (site.images.length === 0) return { paths, images, notCopied };
  const results = await fetcher.bytes(site.images);
  const fileOf = firstFileOfImages(site);
  for (const [index, result] of results.entries()) {
    const address = site.images[index]!;
    const type = result.ok && result.bytes.byteLength <= MAX_SOURCE_IMAGE_BYTES ? imageType(result.bytes) : null;
    if (!result.ok || !type) {
      const sourcePath = fileOf.get(index) ?? address;
      notCopied.push({ sourcePath, href: site.pageHrefs[sourcePath] ?? null, detail: address, message: NOT_COPIED[notCopiedReason(result)] });
      continue;
    }
    const folder = (await hashContent(address)).slice(0, IMAGE_FOLDER_LENGTH);
    const path = `${site.imageFolder}/${folder}/${assetBaseName(imageFileName(address))}.${EXTENSIONS[type]}`;
    paths[index] = path;
    images.set(path, result.bytes);
  }
  return { paths, images, notCopied };
}

function notCopiedReason(result: SiteBytesResult): NotCopiedReason {
  if (!result.ok) return result.reason === "too_large" ? "too_large" : "no_file";
  return result.bytes.byteLength > MAX_SOURCE_IMAGE_BYTES ? "too_large" : "other_type";
}

/**
 * The file name of an image address, so the copy keeps the name of the
 * original: `…/Big Bend.jpg?w=100` → `Big Bend.jpg`. An image service names
 * the file in its `url` parameter. Empty when the address has no file name.
 */
function imageFileName(address: string): string {
  try {
    const url = new URL(address);
    const inner = url.searchParams.get("url");
    const path = inner ? new URL(inner, url).pathname : url.pathname;
    return decodeURIComponent(path.split("/").pop() ?? "");
  } catch {
    return "";
  }
}

/** The type that the bytes declare. A server can name any content type, so it does not count. */
function imageType(bytes: Uint8Array): RasterImageType | "image/svg+xml" | null {
  return sniffRasterImage(bytes) ?? (looksLikeSvg(bytes) ? "image/svg+xml" : null);
}

/** The image pipeline cleans every SVG later. This only finds the type. */
function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, 4096)).replace(/^\uFEFF/, "");
  const rest = head.replace(/^(?:\s|<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)*/i, "");
  return /^<svg[\s>]/i.test(rest);
}

/** The same pages and images give the same hash, whatever order the site sent them in. */
async function snapshotHash(files: Record<string, string>, images: Map<string, Uint8Array>): Promise<string> {
  const entries = await Promise.all([
    ...Object.entries(files).map(async ([path, text]) => `${path}\t${await hashContent(text)}`),
    ...[...images].map(async ([path, bytes]) => `${path}\t${await hashContent(bytes)}`),
  ]);
  return hashContent(entries.sort().join("\n"));
}
