import { DOCS_CHAT_CONTEXT_HEADER } from "@doxahq/api-bridge";
import { createDocsChatBilling } from "@doxahq/billing";
import { DOCS_CHAT_LIMITS } from "@doxahq/contracts/docs-chat";
import { DOCS_CHAT_DEFAULT_MODEL, docsChatModelProvider } from "@doxahq/docs-chat";
import { createTypesenseReader, type SearchReader } from "@doxahq/docs-search/providers";

import type { Env } from "../../env";
import { RequestBodyTooLarge, readBoundedBodyWithin } from "../../http/bounded-body";
import { DocsChatRepository } from "../../repositories/docs-chat";
import { DocsChatLogRepository } from "../../repositories/docs-chat-log";
import { billingConfigFor } from "../../services/billing/config";
import { billingCoreFromEnv, type BillingCore } from "../../services/billing/core";
import { DocsChatBillingGate } from "../../services/docs-chat/billing";
import { answerDocsChat, docsChatProblem, type DocsChatServiceDeps } from "../../services/docs-chat/service";
import { DocsChatSiteLoader } from "../../services/docs-chat/site-context";
import { createVisitorHasher } from "../../services/docs-chat/visitor";
import { createR2DocsContentStore } from "../../services/docs-content/store";
import { typesenseHostOf } from "../../services/docs-search/typesense-host";

/** A slow client gets this long to send its question. */
const BODY_TIMEOUT_MS = 10_000;

export interface DocsChatHandlerDeps {
  env: Env;
  createExecutionContext(): ExecutionContext;
}

/**
 * The origin side of `DocsChatApi.answer`. The origin router checked the
 * origin key, so the context header comes from the edge, which took it from
 * the dispatcher's resolution. Everything that lasts across requests (the
 * version cache, the search client, the token broker) is built once here.
 */
export function createDocsChatHandler(deps: DocsChatHandlerDeps): (request: Request) => Promise<Response> {
  const { env } = deps;
  const service = createServiceDeps(env);

  return async (request) => {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
    if (env.DOCS_CHAT_ENABLED !== "true") {
      return docsChatProblem(403, { code: "chat_off", title: "Chat is not available on this site." });
    }

    let body: unknown;
    try {
      const bytes = await readBoundedBodyWithin(request, DOCS_CHAT_LIMITS.requestBytes, BODY_TIMEOUT_MS);
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch (cause) {
      if (cause instanceof RequestBodyTooLarge) {
        return docsChatProblem(413, { code: "body_too_large", title: "The question is too long." });
      }
      return docsChatProblem(400, { code: "invalid_request", title: "The request is not valid JSON." });
    }

    const context = parseJsonHeader(request.headers.get(DOCS_CHAT_CONTEXT_HEADER));
    const executionContext = deps.createExecutionContext();
    return answerDocsChat(
      { context, body, signal: request.signal },
      { ...service, waitUntil: (work) => executionContext.waitUntil(work) },
    );
  };
}

function createServiceDeps(env: Env): Omit<DocsChatServiceDeps, "waitUntil"> {
  const store = createR2DocsContentStore(env.DOCS_BUCKET);
  const repository = new DocsChatRepository(env);
  const { enforcement } = billingConfigFor(env);
  let core: BillingCore | null = null;
  const billingCore = () => (core ??= billingCoreFromEnv(env));

  return {
    sites: new DocsChatSiteLoader({ sites: repository, store }),
    searchReader: createSearchReader(env),
    store,
    billing: new DocsChatBillingGate({
      mode: enforcement,
      catalog: billingCore().catalog,
      usage: repository,
      port: (live) =>
        createDocsChatBilling({
          catalog: billingCore().catalog,
          meter: billingCore().meter,
          resolveSite: async () => {
            const view = await billingCore().entitlements.forProject(live.projectId);
            return { accountId: view.account.id, entitlements: view.entitlements };
          },
        }),
      now: () => new Date(),
    }),
    usage: repository,
    log: env.DOCS_CHAT_LOG_QUESTIONS === "true" ? new DocsChatLogRepository(env) : null,
    provider: () => createModelProvider(env),
    visitorHash: createVisitorHasher(env.DOCS_CHAT_VISITOR_KEY),
    now: () => new Date(),
  };
}

function createSearchReader(env: Env): SearchReader | null {
  const host = typesenseHostOf(env);
  const apiKey = env.SEARCH_TYPESENSE_SEARCH_KEY?.trim();
  return host && apiKey ? createTypesenseReader({ host, apiKey }) : null;
}

/** A federation token in production; the static key only in local development. */
async function createModelProvider(env: Env) {
  const model = env.DOCS_CHAT_MODEL?.trim() || DOCS_CHAT_DEFAULT_MODEL;
  if (env.MODEL_TOKEN_BROKER) {
    const { token } = await env.MODEL_TOKEN_BROKER.getToken();
    return docsChatModelProvider({ authToken: token }, model);
  }
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  return apiKey ? docsChatModelProvider({ apiKey }, model) : null;
}

function parseJsonHeader(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
