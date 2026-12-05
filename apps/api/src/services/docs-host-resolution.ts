import type { DocsDomainResolution } from "@doxahq/contracts";
import { DocsRepository, type DocsRepositoryEnv } from "../repositories/docs";
import {
  DocsDomainsRepository,
  type PreferredDocsAddress,
} from "../repositories/docs-domains";
import { PreviewChannelsRepository } from "../repositories/preview-channels";
import { withHostingTier } from "./billing/hosting-tier";
import {
  parseGeneratedDocsSubdomain,
  parseGenerationPreviewSubdomain,
} from "../utils/docs-url";

export type DocsResolutionEnv = Omit<DocsRepositoryEnv, "DOCS_CACHE_INVALIDATOR"> & {
  DOCS_BASE_DOMAIN?: string;
};

export async function resolveDocsHost(
  env: DocsResolutionEnv,
  hostname: string,
): Promise<DocsDomainResolution | null> {
  const generationPreview = parseGenerationPreviewSubdomain(
    hostname,
    env.DOCS_BASE_DOMAIN,
  );
  if (generationPreview) {
    const resolution = await new DocsRepository(env).resolveGenerationPreview(
      generationPreview,
    );
    return resolution
      ? { ...resolution, renderTarget: "generation_snapshot" }
      : null;
  }

  const domains = new DocsDomainsRepository(env);
  const explicitDomain = await domains.resolveByHostname(hostname);
  if (explicitDomain) {
    return withHostingTier(env, {
      ...explicitDomain,
      renderTarget: "production",
      // A subpath wins over a custom domain; nothing wins over the subpath.
      ...(explicitDomain.domainKind === "custom_domain"
        ? canonicalUrlField(await domains.findCanonicalAddress(explicitDomain.siteId))
        : {}),
    });
  }

  const preview = await new PreviewChannelsRepository(env).resolveByHostname(
    hostname,
  );
  if (preview) return { ...preview, renderTarget: "preview" };

  const generatedSubdomain = parseGeneratedDocsSubdomain(
    hostname,
    env.DOCS_BASE_DOMAIN,
  );
  if (!generatedSubdomain) return null;

  const site = await new DocsRepository(env).resolveBySlug(
    generatedSubdomain.projectSlug,
  );
  if (!site) return null;

  // A site with a working customer domain has one public address: its
  // `doxa.page` hostname only redirects there.
  const canonical = await domains.findCanonicalAddress(site.siteId);
  return withHostingTier(env, {
    ...site,
    hostname: generatedSubdomain.hostname,
    domainKind: "doxa_subdomain",
    renderTarget: "production",
    ...(canonical?.publicUrl
      ? canonicalUrlField(canonical)
      : canonical
        ? { canonicalHostname: canonical.hostname }
        : {}),
  });
}

function canonicalUrlField(
  canonical: PreferredDocsAddress | null,
): Pick<DocsDomainResolution, "canonicalUrl"> {
  return canonical?.publicUrl ? { canonicalUrl: canonical.publicUrl } : {};
}
