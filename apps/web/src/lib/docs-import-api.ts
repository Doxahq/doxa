import {
  adoptDocsImportResponseSchema,
  createDocsImportPreviewResponseSchema,
  createDocsImportResponseSchema,
  docsImportUrlCheckSchema,
  lookupDocsImportResponseSchema,
  projectDocsImportSchema,
  updateDocsImportAdoptionResponseSchema,
  type AdoptDocsImportInput,
  type AdoptDocsImportResponse,
  type CheckDocsImportUrlsInput,
  type ClaimDocsImportInput,
  type CompareDocsImportInput,
  type CreateDocsImportInput,
  type CreateDocsImportPreviewInput,
  type CreateDocsImportPreviewResponse,
  type DocsImportAdoptionDto,
  type DocsImportDto,
  type DocsImportLookupDto,
  type DocsImportSoonTool,
  type DocsImportUrlCheck,
  type ProjectDocsImportDto,
} from "@doxahq/contracts/docs-import"

import { apiFetch } from "~/lib/platform-api"

function projectImportPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/import`
}

function previewPath(token: string): string {
  return `/imports/${encodeURIComponent(token)}`
}

/** Creates a project from a docs site or a repository. The import then runs in the background. */
export async function startProjectImport(input: CreateDocsImportInput): Promise<DocsImportDto> {
  const body = await apiFetch<unknown>("/projects/import", { method: "POST", json: input })
  return createDocsImportResponseSchema.parse(body).import
}

export async function getProjectImport(projectId: string): Promise<ProjectDocsImportDto> {
  return projectDocsImportSchema.parse(await apiFetch<unknown>(projectImportPath(projectId)))
}

/** An import that this person started. It stays readable after a failure deleted its project. */
export async function getStartedImport(importId: string): Promise<DocsImportDto> {
  const body = await apiFetch<unknown>(`/projects/import/${encodeURIComponent(importId)}`)
  return createDocsImportResponseSchema.parse(body).import
}

/** Reads the repository again and publishes what changed. */
export async function syncProjectImport(projectId: string): Promise<DocsImportDto> {
  const body = await apiFetch<unknown>(`${projectImportPath(projectId)}/sync`, { method: "POST" })
  return createDocsImportResponseSchema.parse(body).import
}

/** Checks that every old URL opens a page or a redirect, with the URLs that a person adds. */
export async function checkProjectImportUrls(
  projectId: string,
  input: CheckDocsImportUrlsInput,
): Promise<DocsImportUrlCheck> {
  const body = await apiFetch<unknown>(`${projectImportPath(projectId)}/url-check`, { method: "POST", json: input })
  return docsImportUrlCheckSchema.parse(body)
}

/** Unlocks the domain although some old URLs open no page. */
export async function acceptMissingImportUrls(projectId: string): Promise<void> {
  await apiFetch<unknown>(`${projectImportPath(projectId)}/accept-missing-urls`, { method: "POST" })
}

/** Compares each page with the live docs, in the background. Without an address, the last one counts. */
export async function compareProjectImport(projectId: string, input: CompareDocsImportInput = {}): Promise<DocsImportDto> {
  const body = await apiFetch<unknown>(`${projectImportPath(projectId)}/comparison`, { method: "POST", json: input })
  return createDocsImportResponseSchema.parse(body).import
}

/** Makes Doxa the source of the imported docs, and starts the first Doxabot run on them. */
export async function adoptProjectImport(projectId: string, input: AdoptDocsImportInput): Promise<AdoptDocsImportResponse> {
  const body = await apiFetch<unknown>(`${projectImportPath(projectId)}/adoption`, { method: "POST", json: input })
  return adoptDocsImportResponseSchema.parse(body)
}

/** Changes how much Doxabot may change on an adopted site. */
export async function updateImportChangeScope(projectId: string, input: AdoptDocsImportInput): Promise<DocsImportAdoptionDto> {
  const body = await apiFetch<unknown>(`${projectImportPath(projectId)}/adoption`, { method: "PATCH", json: input })
  return updateDocsImportAdoptionResponseSchema.parse(body).adoption
}

/** Starts a public preview. The token is the secret part of its link. */
export async function startImportPreview(input: CreateDocsImportPreviewInput): Promise<CreateDocsImportPreviewResponse> {
  return createDocsImportPreviewResponseSchema.parse(await apiFetch<unknown>("/imports", { method: "POST", json: input }))
}

export async function getImportPreview(token: string): Promise<DocsImportDto> {
  return createDocsImportResponseSchema.parse(await apiFetch<unknown>(previewPath(token))).import
}

/** Moves a preview into the account of the signed-in person. */
export async function claimImportPreview(token: string, input: ClaimDocsImportInput = {}): Promise<DocsImportDto> {
  const body = await apiFetch<unknown>(`${previewPath(token)}/claim`, { method: "POST", json: input })
  return createDocsImportResponseSchema.parse(body).import
}

/** What a pasted link points to: a docs site with its tool and page count, or a repository. Needs no session. */
export async function lookupDocsImport(link: string, signal?: AbortSignal): Promise<DocsImportLookupDto> {
  const body = await apiFetch<unknown>("/imports/lookup", { method: "POST", json: { link }, signal })
  return lookupDocsImportResponseSchema.parse(body).lookup
}

/** "Tell me when it is ready" for a docs tool that Doxa does not import yet. Asking twice is the same as once. */
export async function requestDocsImportTool(tool: DocsImportSoonTool): Promise<void> {
  await apiFetch<unknown>("/projects/import/tool-requests", { method: "POST", json: { tool } })
}
