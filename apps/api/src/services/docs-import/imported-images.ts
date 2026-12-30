import {
  DOCS_ASSET_LIMITS,
  docsAssetArtifactPath,
  docsAssetFileNameSchema,
  docsAssetUrlPath,
  type DocsAssetExtension,
} from "@doxahq/contracts/docs-assets";
import type { DocsImportReportItem } from "@doxahq/contracts/docs-import";
import { importedImageUrl, replaceImportedImageUrls, type ConvertedPage, type ConvertedSite } from "@doxahq/docs-import/types";
import type { Env } from "../../env";
import { mapWithConcurrency } from "../../utils/concurrency";
import { prepareImportedImage, type ImportedImageCheck } from "../docs-branches/assets/asset-content";
import { assetBaseName } from "../docs-branches/assets/asset-name";
import { hashContent, type VersionFile } from "./version-files";

/** The image worker runs two jobs at once, and uploads of other people use it too. */
const IMAGE_CONCURRENCY = 2;
const PATH_HASH_LENGTH = 8;

const REFUSALS: Record<Extract<ImportedImageCheck, { ok: false }>["reason"], string> = {
  too_large: `This image is larger than ${DOCS_ASSET_LIMITS.maxBytes / (1024 * 1024)} MB, also after compression.`,
  unsupported_type: "This file is not a PNG, JPEG, WebP, GIF or SVG image.",
  busy: "Doxa could not check this image. Sync again to add it.",
};
const MISSING = "This image is larger than 20 MB, or it is not in the repository.";

export interface ImportedImages {
  pages: ConvertedPage[];
  files: VersionFile[];
  missing: DocsImportReportItem[];
}

/**
 * Prepares the images that the pages use and writes their final URLs into the
 * pages. Each image is dropped from `sources` once it is ready, so a large
 * import does not hold both copies.
 */
export async function importImages(
  env: Pick<Env, "SVG_CLEANER" | "IMAGE_COMPRESSOR">,
  site: Pick<ConvertedSite, "pages" | "images">,
  sources: Map<string, Uint8Array>,
): Promise<ImportedImages> {
  const stored = await mapWithConcurrency(site.images, IMAGE_CONCURRENCY, async ({ sourcePath, content }) => {
    // A drawing in a page, such as an `<svg>` icon, has its text and no file.
    const bytes = sources.get(sourcePath) ?? (content === undefined ? undefined : new TextEncoder().encode(content));
    if (!bytes) return { name: await assetName(sourcePath, "png"), file: null, problem: MISSING };
    const checked = await prepareImportedImage(bytes, { cleaner: env.SVG_CLEANER, compressor: env.IMAGE_COMPRESSOR });
    sources.delete(sourcePath);
    if (!checked.ok) return { name: await assetName(sourcePath, "png"), file: null, problem: REFUSALS[checked.reason] };
    const name = await assetName(sourcePath, checked.asset.extension);
    const file: VersionFile = {
      path: docsAssetArtifactPath(name),
      content: checked.asset.bytes,
      contentType: checked.asset.contentType,
    };
    return { name, file, problem: null };
  });

  const missing = stored.flatMap(({ problem }, index): DocsImportReportItem[] => {
    if (problem === null) return [];
    const imagePath = site.images[index]?.sourcePath ?? "";
    const page = site.pages.find(({ content }) => usesImage(content, index));
    return [{ sourcePath: page?.sourcePath ?? imagePath, href: page?.href ?? null, detail: imagePath, message: problem }];
  });

  return {
    files: stored.flatMap(({ file }) => (file ? [file] : [])),
    missing,
    // A missing image keeps a path of its own, so an upload with that name repairs the page.
    pages: site.pages.map((page) => ({
      ...page,
      content: replaceImportedImageUrls(page.content, (index) => {
        const image = stored[index];
        return image ? docsAssetUrlPath(image.name) : importedImageUrl(index);
      }),
    })),
  };
}

/**
 * The hash is of the repository path. A changed image keeps its URL, so the
 * next sync changes the image and not every page that shows it.
 */
async function assetName(sourcePath: string, extension: DocsAssetExtension): Promise<string> {
  const hash = (await hashContent(sourcePath)).slice(0, PATH_HASH_LENGTH);
  const base = assetBaseName(sourcePath)
    .slice(0, DOCS_ASSET_LIMITS.maxBaseNameLength - PATH_HASH_LENGTH - 1)
    .replace(/-+$/, "");
  return docsAssetFileNameSchema.parse(`${base}-${hash}.${extension}`);
}

function usesImage(content: string, index: number): boolean {
  const url = importedImageUrl(index);
  const at = content.indexOf(url);
  return at >= 0 && !/\d/.test(content.charAt(at + url.length));
}
