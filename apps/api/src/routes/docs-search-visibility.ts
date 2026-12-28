import {
  updateDocsSearchVisibilityInputSchema,
  type DocsSearchVisibility,
} from "@doxahq/contracts/docs-visibility";
import { createApiRouter, type ApiApp, type ApiContext } from "../http/app";
import { readValidBody } from "../http/body";
import { withProjectAccess } from "../http/project-access";
import { error, json, notFound } from "../http/response";
import { DocsSearchVisibilityRepository } from "../repositories/docs-search-visibility";
import { createGeneratedDocsHostname } from "../utils/docs-url";

/**
 * Mounted under `/projects/:projectId/search-visibility`: hides the site's
 * `doxa.page` hostname from search engines. It applies at once to the live
 * site, so it is no part of `doxa.json`, which changes with a publish.
 */
export function createDocsSearchVisibilityRoutes(): ApiApp {
  const app = createApiRouter();

  app.get("/", (context) =>
    withProjectAccess(context, "project.read", (access) =>
      visibilityResponse(context, new DocsSearchVisibilityRepository(context.env), access.projectId),
    ),
  );

  app.put("/", (context) =>
    withProjectAccess(context, "site.write", async (access) => {
      const input = await readValidBody(context.req.raw, updateDocsSearchVisibilityInputSchema);
      if (input === null) return error("Invalid search visibility.", 400);
      const visibility = new DocsSearchVisibilityRepository(context.env);
      await visibility.setSearchEngineVisibility(access.projectId, input.hiddenFromSearchEngines);
      return visibilityResponse(context, visibility, access.projectId);
    }),
  );

  return app;
}

async function visibilityResponse(
  context: ApiContext,
  visibility: DocsSearchVisibilityRepository,
  projectId: string,
): Promise<Response> {
  const site = await visibility.getSearchEngineVisibility(projectId);
  const hostname = site && createGeneratedDocsHostname(site.projectSlug, context.env.DOCS_BASE_DOMAIN);
  if (!hostname) return notFound();
  const body: DocsSearchVisibility = { hostname, hiddenFromSearchEngines: site.hidden };
  return json(body);
}
