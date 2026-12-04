import type {
  DocsDomainResolution,
  DocsHostResolution,
} from "@doxahq/contracts";

/** Narrows a domain resolution to the fields that renderer RPCs may receive. */
export function toHostResolution(
  resolution: DocsDomainResolution,
): DocsHostResolution {
  return {
    siteId: resolution.siteId,
    projectId: resolution.projectId,
    projectSlug: resolution.projectSlug,
    publishedVersionId: resolution.publishedVersionId,
    artifactPrefix: resolution.artifactPrefix,
    manifestPath: resolution.manifestPath,
    accessPolicy: resolution.accessPolicy,
    // Canonical links of each address point to that address. Docs hosts
    // serve HTTPS only (M23). A proxy host serves the customer's address.
    siteUrl: resolution.publicUrl ?? `https://${resolution.hostname}`,
  };
}
