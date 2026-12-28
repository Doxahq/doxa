import { createAuth } from "@doxahq/auth";
import { createApiRouter, type ApiContext } from "./http/app";
import { withSignedInCookieSync } from "./http/signed-in-cookie";
import { handleCurrentUser } from "./http/auth";
import { corsPolicy, csrfProtection, securityHeaders } from "./http/middleware";
import { requestBodyTooLarge } from "./http/body";
import { limitRequestBody, RequestBodyTooLarge } from "./http/bounded-body";
import { toSafeErrorLog } from "./http/error-log";
import { reportServerError } from "./http/error-report";
import { withRequestScope, type ScopedFetch } from "./http/request-scope";
import { error, json, notFound } from "./http/response";
import { createApprovalRequestLinkRoutes } from "./routes/approval-requests";
import { createUserApprovalSettingsRoutes } from "./routes/approval-settings";
import {
  createAgentAccessRoutes,
  createOAuthAuthorizeRoutes,
} from "./routes/agent-access";
import { createBillingRoutes } from "./routes/billing";
import { createEmailPreferencesRoutes, createEmailUnsubscribeRoutes } from "./routes/email";
import { createGitHubRoutes } from "./routes/github";
import { createInternalRoutes } from "./routes/internal";
import { createJobRoutes } from "./routes/jobs";
import { createPrivacySettingsRoutes } from "./routes/privacy-settings";
import { createImportPreviewRoutes } from "./routes/docs-imports";
import { createProjectRoutes } from "./routes/projects";
import { createSignInRoutes } from "./routes/sign-in";
import { createTeamInviteRoutes, createTeamRoutes } from "./routes/teams";
import { authAnalyticsEvents } from "./services/analytics/auth-analytics-events";
import { productAnalyticsOf } from "./services/analytics/product-analytics";
import { OutboxAuthMailer } from "./services/auth/outbox-auth-mailer";
import { agentSignupDispatch } from "./services/agent-signup/agent-signup-dispatch";
import { createReadinessProbe, readinessChecksFromEnv } from "./services/readiness";
import type { Env } from "./env";
import { oauthProviderDispatch } from "./services/oauth/provider-dispatch";

/**
 * One probe for the process. Each request passes its own env, which carries
 * the database scope of that request.
 */
const readinessProbe = createReadinessProbe((env: Env) => readinessChecksFromEnv(env));

/** Sign-in and session requests are small. */
const AUTH_BODY_MAX_BYTES = 1024 * 1024;

/**
 * Better Auth, with the dashboard's signed-in marker kept in step (SEC-021). Only
 * these routes get the mailer: they serve email and password sign-up, verification
 * and password reset.
 */
async function handleAuth(context: ApiContext): Promise<Response> {
  const auth = createAuth(context.env, context.req.raw, context.executionCtx, {
    mailer: OutboxAuthMailer.fromEnv(context.env),
    events: authAnalyticsEvents(productAnalyticsOf(context.env)),
  });
  const response = await auth.handler(limitRequestBody(context.req.raw, AUTH_BODY_MAX_BYTES));
  return withSignedInCookieSync(context.req.raw, response, context.env);
}

/**
 * The public HTTP API: every route, with the OAuth provider, security
 * headers, CORS and CSRF in front. The Worker and the Node server both serve
 * it through `createApiRequestHandler`.
 */
export function createApiApp() {
  const app = createApiRouter();

  // First, so provider paths skip the Hono CORS, CSRF, and header middleware:
  // the provider owns their rules (spec 6.2).
  app.use("*", agentSignupDispatch());
  app.use("*", oauthProviderDispatch());
  app.use("*", securityHeaders());
  app.use("*", corsPolicy());
  app.use("*", csrfProtection());

  app.get("/health", () => json({ ok: true, service: "doxa-api" }));

  // For uptime monitors: 200 when Postgres and Valkey answer, else 503. The
  // body names each check and its result, never an error.
  app.get("/health/ready", async (context) => {
    const report = await readinessProbe(context.env);
    return Response.json(
      { ok: report.ok, service: "doxa-api", checks: report.checks },
      { status: report.ok ? 200 : 503, headers: { "cache-control": "no-store" } },
    );
  });

  app.all("/api/auth", (context) => {
    return handleAuth(context);
  });

  app.all("/api/auth/*", (context) => {
    return handleAuth(context);
  });

  app.get("/me", (context) => handleCurrentUser(context));
  app.route("/sign-in", createSignInRoutes());
  app.route("/github", createGitHubRoutes());
  app.route("/projects", createProjectRoutes());
  app.route("/imports", createImportPreviewRoutes());
  app.route("/jobs", createJobRoutes());
  app.route("/internal", createInternalRoutes());
  app.route("/oauth", createOAuthAuthorizeRoutes());
  app.route("/agent-access", createAgentAccessRoutes());
  app.route("/approval-requests", createApprovalRequestLinkRoutes());
  app.route("/approval-settings", createUserApprovalSettingsRoutes());
  app.route("/teams", createTeamRoutes());
  app.route("/team-invites", createTeamInviteRoutes());
  app.route("/email-preferences", createEmailPreferencesRoutes());
  app.route("/email", createEmailUnsubscribeRoutes());
  app.route("/privacy-settings", createPrivacySettingsRoutes());
  app.route("/billing", createBillingRoutes());

  app.notFound(() => notFound());

  app.onError(async (err, context) => {
    if (err instanceof RequestBodyTooLarge) return requestBodyTooLarge();
    console.error("Unhandled request error.", toSafeErrorLog(err));
    await reportServerError(context, err, 500);
    return error("Internal server error.", 500);
  });

  return app;
}

/**
 * One API request: one database scope (closed after the response and its
 * background work), plus the per-request response headers.
 */
export function createApiRequestHandler(app = createApiApp()): ScopedFetch {
  return withRequestScope((request, env, context) => app.fetch(request, env, context));
}
