import type { Env } from "../env";
import {
  DocsDomainsRepository,
  type PreferredDocsAddress,
} from "../repositories/docs-domains";
import { createDocsAddressUrl, createDocsUrl } from "./docs-url";

export async function withPreferredDocsUrls<T extends { id: string; slug: string }>(
  projects: T[],
  env: Env,
): Promise<Array<T & { docsUrl: string | null }>> {
  const preferredAddresses = await new DocsDomainsRepository(env).listPreferredAddresses(
    projects.map((project) => project.id),
  );

  return projects.map((project) => withDocsUrl(project, env, preferredAddresses.get(project.id)));
}

export async function withPreferredDocsUrl<T extends { id: string; slug: string }>(
  project: T,
  env: Env,
): Promise<T & { docsUrl: string | null }> {
  const [result] = await withPreferredDocsUrls([project], env);
  return result;
}

export function withDocsUrl<T extends { slug: string }>(
  project: T,
  env: Env,
  preferredAddress?: PreferredDocsAddress,
): T & { docsUrl: string | null } {
  return {
    ...project,
    docsUrl: preferredAddress
      ? createDocsAddressUrl(preferredAddress, env)
      : createDocsUrl(project.slug, env),
  };
}
