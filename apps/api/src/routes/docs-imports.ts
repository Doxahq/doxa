import { PlanLimitError } from "@doxahq/billing";
import { clientIpRateLimitKey } from "@doxahq/contracts/client-ip";
import {
  adoptDocsImportInputSchema,
  checkDocsImportUrlsInputSchema,
  claimDocsImportInputSchema,
  compareDocsImportInputSchema,
  createDocsImportInputSchema,
  createDocsImportPreviewInputSchema,
  lookupDocsImportInputSchema,
  requestDocsImportToolInputSchema,
  type DocsImportErrorCode,
} from "@doxahq/contracts/docs-import";
import { z } from "zod";
import { createApiRouter, type ApiApp, type ApiContext } from "../http/app";
import { withUser } from "../http/auth";
import { planLimitResponse } from "../http/billing-errors";
import { readValidBody } from "../http/body";
import { withProjectAccess } from "../http/project-access";
import { generationStartOutcomeResponse } from "../http/generation-start-response";
import { error, json, notFound } from "../http/response";
import { parseValidatedJson } from "../http/validation";
import { billingConfigFor } from "../services/billing/config";
import { reportPlanLimitHit } from "../services/billing/plan-limit-analytics";
import { DocsImportToolRequestsRepository } from "../repositories/docs-import-tool-requests";
import { DocsImportError } from "../services/docs-import/errors";
import { ImportAdoptionService } from "../services/docs-import/import-adoption";
import { ImportPreviewsService } from "../services/docs-import/import-previews";
import { findOwnImport } from "../services/docs-import/import-reader";
import { toLookupDto } from "../services/docs-import/import-source";
import { ProjectImportsService, type ImportServiceDeps } from "../services/docs-import/project-imports";
import { authorizeNewProjectTeam } from "./teams";

const ACCEPTED = { status: 202 };

/** Mounted under `/projects/import`: a new project from GitBook or Mintlify docs, from a repository or the live site. */
export function createImportProjectRoutes(): ApiApp {
  const app = createApiRouter();

  app.post("/", (context) =>
    withUser(context, async (userId) => {
      const input = await parseValidatedJson(context, createDocsImportInputSchema, "Invalid import payload.");
      if (!input.ok) return input.response;
      const { repository, name, teamId, confirmOwnership } = input.data;
      const owner = await authorizeNewProjectTeam(context, userId, teamId);
      if (!owner.ok) return owner.response;
      return withImportErrors(context, userId, async () => {
        const started = await projectImports(context).start({
          userId,
          team: owner.team,
          link: repository,
          name,
          confirmOwnership,
          entryPoint: "dashboard",
        });
        return json({ import: started }, ACCEPTED);
      });
    }),
  );

  // "Tell me when it is ready": the counts set which tool Doxa imports next.
  app.post("/tool-requests", (context) =>
    withUser(context, async (userId) => {
      const input = await parseValidatedJson(context, requestDocsImportToolInputSchema, "Choose a docs tool that Doxa does not import yet.");
      if (!input.ok) return input.response;
      await new DocsImportToolRequestsRepository(context.env).record({ userId, tool: input.data.tool });
      return new Response(null, { status: 204 });
    }),
  );

  // A failed import has no project any more, so its person reads it here.
  app.get("/:importId", (context) =>
    withUser(context, async (userId) => {
      const importId = z.uuid().safeParse(context.req.param("importId"));
      if (!importId.success) return notFound();
      const own = await findOwnImport(context.env, { id: importId.data, userId });
      return own ? json({ import: own }) : notFound();
    }),
  );

  return app;
}

/** Mounted under `/projects/:projectId/import`. */
export function createProjectImportRoutes(): ApiApp {
  const app = createApiRouter();

  app.get("/", (context) =>
    withProjectAccess(context, "project.read", async ({ projectId }) =>
      json(await projectImports(context).read(projectId)),
    ),
  );

  app.post("/sync", (context) =>
    withProjectAccess(context, "docs.publish", ({ projectId, actorUserId }) =>
      withImportErrors(context, actorUserId, async () =>
        json({ import: await projectImports(context).sync({ projectId, userId: actorUserId }) }, ACCEPTED),
      ),
    ),
  );

  app.post("/url-check", (context) =>
    withProjectAccess(context, "docs.publish", async ({ projectId, actorUserId }) => {
      const input = await readValidBody(context.req.raw, checkDocsImportUrlsInputSchema, { optional: true });
      if (input === null) return error("Send the old URLs as a list of paths or full URLs.", 400);
      return withImportErrors(context, actorUserId, async () =>
        json(await projectImports(context).checkUrls({ projectId, userId: actorUserId, urls: input.urls })),
      );
    }),
  );

  app.post("/comparison", (context) =>
    withProjectAccess(context, "docs.publish", async ({ projectId, actorUserId }) => {
      const input = await readValidBody(context.req.raw, compareDocsImportInputSchema, { optional: true });
      if (input === null) return error("Enter the address of the live docs, for example docs.acme.com.", 400);
      return withImportErrors(context, actorUserId, async () =>
        json({ import: await projectImports(context).compareWithSite({ projectId, siteUrl: input.siteUrl }) }, ACCEPTED),
      );
    }),
  );

  // Adopt mode. Doxabot runs cost credits and read the code, so the people who start generations adopt.
  app.post("/adoption", (context) =>
    withProjectAccess(context, "generation.run", async ({ projectId, actorUserId, ownerUserId }) => {
      const input = await parseValidatedJson(context, adoptDocsImportInputSchema, "Choose how much Doxabot may change.");
      if (!input.ok) return input.response;
      return withImportErrors(context, actorUserId, async () => {
        const result = await importAdoption(context).adopt({ projectId, ownerUserId, actorUserId, changeScope: input.data.changeScope });
        if (result.outcome === "start_refused") {
          if (result.start.outcome === "billing_refused") reportPlanLimitHit(context.env, actorUserId, result.start.error, projectId);
          return generationStartOutcomeResponse(result.start, context.env);
        }
        return json({ adoption: result.adoption, jobId: result.start.job.id }, ACCEPTED);
      });
    }),
  );

  app.patch("/adoption", (context) =>
    withProjectAccess(context, "generation.run", async ({ projectId, actorUserId }) => {
      const input = await parseValidatedJson(context, adoptDocsImportInputSchema, "Choose how much Doxabot may change.");
      if (!input.ok) return input.response;
      return withImportErrors(context, actorUserId, async () =>
        json({ adoption: await importAdoption(context).setChangeScope(projectId, input.data.changeScope) }),
      );
    }),
  );

  // Only an owner or an admin can move the domain, so only they can unlock it.
  app.post("/accept-missing-urls", (context) =>
    withProjectAccess(context, "domains.write", ({ projectId, actorUserId }) =>
      withImportErrors(context, actorUserId, async () => json(await projectImports(context).acceptMissingUrls(projectId))),
    ),
  );

  return app;
}

/** Mounted under `/imports`: previews of public repositories and live docs sites, without a session. */
export function createImportPreviewRoutes(): ApiApp {
  const app = createApiRouter();

  // What a pasted link points to: the tool, the name and the page count of a site.
  app.post("/lookup", async (context) => {
    const input = await parseValidatedJson(context, lookupDocsImportInputSchema, "Paste the address of your docs, or a GitHub link.");
    if (!input.ok) return input.response;
    return withImportErrors(context, null, async () => {
      const source = await importPreviews(context).lookup({ link: input.data.link, clientIpKey: clientIpKeyOf(context) });
      return privateJson({ lookup: toLookupDto(source) });
    });
  });

  app.post("/", async (context) => {
    const input = await parseValidatedJson(context, createDocsImportPreviewInputSchema, "Invalid import payload.");
    if (!input.ok) return input.response;
    return withImportErrors(context, null, async () =>
      privateJson(
        await importPreviews(context).start({
          ...input.data,
          clientIpKey: clientIpKeyOf(context),
        }),
        ACCEPTED,
      ),
    );
  });

  app.get("/:token", (context) =>
    withImportErrors(context, null, async () => {
      const preview = await importPreviews(context).read(context.req.param("token"));
      return preview ? privateJson({ import: preview }) : notFound();
    }),
  );

  app.post("/:token/claim", (context) =>
    withUser(context, async (userId) => {
      const input = await readValidBody(context.req.raw, claimDocsImportInputSchema, { optional: true });
      if (input === null) return error("Invalid claim payload.", 400);
      const owner = await authorizeNewProjectTeam(context, userId, input.teamId);
      if (!owner.ok) return owner.response;
      return withImportErrors(context, userId, async () => {
        const claimed = await importPreviews(context).claim({
          token: context.req.param("token"),
          userId,
          team: owner.team,
          name: input.name,
          confirmOwnership: input.confirmOwnership,
        });
        return claimed ? privateJson({ import: claimed }) : notFound();
      });
    }),
  );

  return app;
}

const ERROR_STATUS: Record<DocsImportErrorCode, number> = {
  repository_not_found: 404,
  repository_app_required: 409,
  repository_too_large: 422,
  too_many_files: 422,
  docs_not_found: 422,
  docs_tool_unsupported: 422,
  docs_site_unreadable: 422,
  docs_site_blocked: 422,
  ownership_not_confirmed: 422,
  site_too_large: 422,
  repository_unknown: 422,
  github_rate_limited: 503,
  project_limit_reached: 403,
  preview_limit_reached: 429,
  import_expired: 410,
  import_not_ready: 409,
  import_already_claimed: 409,
  import_in_progress: 409,
  import_failed: 500,
  import_adopted: 409,
  repository_required: 409,
  import_not_adopted: 409,
};

function clientIpKeyOf(context: ApiContext): string | null {
  const clientIp = context.req.header("cf-connecting-ip");
  return clientIp ? clientIpRateLimitKey(clientIp) : null;
}

async function withImportErrors(
  context: ApiContext,
  userId: string | null,
  run: () => Promise<Response>,
): Promise<Response> {
  try {
    return await run();
  } catch (cause) {
    if (cause instanceof DocsImportError) return error(cause.message, ERROR_STATUS[cause.code], { code: cause.code });
    if (cause instanceof PlanLimitError && userId) {
      reportPlanLimitHit(context.env, userId, cause);
      return planLimitResponse(cause, { returnBaseUrl: billingConfigFor(context.env).returnBaseUrl });
    }
    throw cause;
  }
}

/** A preview answer belongs to one link, so no cache may keep it. */
function privateJson(data: unknown, init: ResponseInit = {}): Response {
  return json(data, { ...init, headers: { "cache-control": "no-store" } });
}

function projectImports(context: ApiContext): ProjectImportsService {
  return new ProjectImportsService(context.env, serviceDeps(context));
}

function importAdoption(context: ApiContext): ImportAdoptionService {
  return ImportAdoptionService.fromEnv(context.env, serviceDeps(context));
}

function importPreviews(context: ApiContext): ImportPreviewsService {
  return new ImportPreviewsService(context.env, serviceDeps(context));
}

function serviceDeps(context: ApiContext): ImportServiceDeps {
  return { defer: (work) => context.executionCtx.waitUntil(work) };
}
