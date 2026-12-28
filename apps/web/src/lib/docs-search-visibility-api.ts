import {
  docsSearchVisibilitySchema,
  type DocsSearchVisibility,
  type UpdateDocsSearchVisibilityInput,
} from "@doxahq/contracts/docs-visibility"

import { apiFetch } from "~/lib/platform-api"

function visibilityPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/search-visibility`
}

/** Whether search engines may index the site's `doxa.page` hostname. */
export async function getDocsSearchVisibility(projectId: string): Promise<DocsSearchVisibility> {
  return docsSearchVisibilitySchema.parse(await apiFetch<unknown>(visibilityPath(projectId)))
}

export async function updateDocsSearchVisibility(
  projectId: string,
  input: UpdateDocsSearchVisibilityInput,
): Promise<DocsSearchVisibility> {
  return docsSearchVisibilitySchema.parse(
    await apiFetch<unknown>(visibilityPath(projectId), { method: "PUT", json: input }),
  )
}
