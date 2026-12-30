import { DOCS_IMPORT_LIMITS } from "@doxahq/contracts/docs-import";

import type { Repository } from "./repository";
import { importedImageUrl, type ConvertedImage } from "./types";

/** The upload limit of a site image. The import job compresses a larger PNG or JPEG. */
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** The folder of the made-up paths of drawings. No repository file has a path in it. */
const DRAWING_FOLDER = "doxa-drawings";
const DRAWING_KEY = "drawing:";

export type ImageResult = { url: string } | { problem: string };

/** Gives each image file that a page uses one place in `ConvertedSite.images`. */
export class ImageRegistry {
  readonly images: ConvertedImage[] = [];
  private readonly urls = new Map<string, string>();
  private drawings = 0;
  private readonly repository: Repository;

  constructor(repository: Repository) {
    this.repository = repository;
  }

  use(sourcePath: string): ImageResult {
    const known = this.urls.get(sourcePath);
    if (known) return { url: known };
    const problem = this.problemOf(sourcePath);
    if (problem) return { problem };
    const url = importedImageUrl(this.images.length);
    this.images.push({ sourcePath });
    this.urls.set(sourcePath, url);
    return { url };
  }

  /** A drawing that a page holds itself, such as `<svg>` code in a card icon. One drawing gets one place. */
  useDrawing(svg: string): ImageResult {
    const key = `${DRAWING_KEY}${svg}`;
    const known = this.urls.get(key);
    if (known) return { url: known };
    if (this.images.length >= DOCS_IMPORT_LIMITS.maxFiles) return { problem: "The site has too many images." };
    this.drawings += 1;
    const url = importedImageUrl(this.images.length);
    this.images.push({ sourcePath: `${DRAWING_FOLDER}/icon-${this.drawings}.svg`, content: svg });
    this.urls.set(key, url);
    return { url };
  }

  problemOf(sourcePath: string): string | null {
    const bytes = this.repository.images.get(sourcePath);
    if (bytes === undefined) return "The image file is not in the repository.";
    if (!/\.(?:png|jpe?g|gif|webp|svg)$/i.test(sourcePath)) return "Doxa does not support this image type.";
    if (bytes > MAX_IMAGE_BYTES && !/\.(?:png|jpe?g)$/i.test(sourcePath)) return "The image is larger than 2 MB.";
    if (this.images.length >= DOCS_IMPORT_LIMITS.maxFiles) return "The site has too many images.";
    return null;
  }
}
