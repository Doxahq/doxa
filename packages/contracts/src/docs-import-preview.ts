import { z } from "zod";

/**
 * The bar on a public import preview: "Preview of owner/name on Doxa". The
 * resolver adds it to the generation preview of an unclaimed import, the
 * dispatcher sends it to the renderer in this header, and the renderer puts
 * the bar in the page. The dispatcher drops the header from every outside
 * request, like all `x-doxa-*` headers.
 */
export const DOCS_INTERNAL_IMPORT_PREVIEW_HEADER = "x-doxa-internal-import-preview";

export const docsImportPreviewSchema = z.object({
  /** `owner/name` on GitHub. */
  repository: z.string().max(141).regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/),
});
export type DocsImportPreview = z.infer<typeof docsImportPreviewSchema>;

/** The import preview of a renderer request; null without a valid header. */
export function readDocsImportPreviewHeader(headers: Headers): DocsImportPreview | null {
  const parsed = docsImportPreviewSchema.safeParse({
    repository: headers.get(DOCS_INTERNAL_IMPORT_PREVIEW_HEADER),
  });
  return parsed.success ? parsed.data : null;
}
