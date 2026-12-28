import { z } from "zod";

/**
 * `GET` and `PUT /projects/:projectId/search-visibility`: whether search
 * engines may index the site's `doxa.page` hostname. A custom domain and a
 * subpath are always visible, so this setting never changes them.
 */
export const docsSearchVisibilitySchema = z.object({
  /** The hostname that the setting is about: `acme.doxa.page`. */
  hostname: z.string(),
  hiddenFromSearchEngines: z.boolean(),
});
export type DocsSearchVisibility = z.infer<typeof docsSearchVisibilitySchema>;

export const updateDocsSearchVisibilityInputSchema = z
  .object({ hiddenFromSearchEngines: z.boolean() })
  .strict();
export type UpdateDocsSearchVisibilityInput = z.infer<typeof updateDocsSearchVisibilityInputSchema>;
