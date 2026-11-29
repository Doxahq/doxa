import type { DocsDomainResolution } from "@doxahq/contracts";
import { clientIpRateLimitKey } from "@doxahq/contracts/client-ip";
import {
  DOCS_CHAT_CONTENT_TYPE,
  DOCS_CHAT_LIMITS,
  DOCS_CHAT_PATH,
  DOCS_CHAT_PROBLEM_CONTENT_TYPE,
  type DocsChatApiRpc,
  type DocsChatProblem,
} from "@doxahq/contracts/docs-chat";

import { toHostResolution } from "./host-resolution";
import { requestDocsRuntime } from "./runtime-trace";
import type { DocsRuntimeRpc } from "./worker-exports";

/** Seconds a limited reader waits. The limits count per minute. */
const RETRY_AFTER_SECONDS = 60;

export interface DocsChatRouteEnv {
  /** The docs chat at the API edge. Without it, chat is off. */
  DOCS_CHAT?: DocsChatApiRpc;
  /** Questions per client per minute. */
  DOCS_CHAT_CLIENT?: RateLimit;
  /** Questions per site per minute. */
  DOCS_CHAT_SITE?: RateLimit;
}

interface DocsChatRouteDependencies {
  resolveHost(hostname: string): Promise<DocsDomainResolution | null>;
  runtime: Pick<DocsRuntimeRpc, "request">;
  env: DocsChatRouteEnv;
}

export function isDocsChatRequest(request: Request): boolean {
  return new URL(request.url).pathname === DOCS_CHAT_PATH;
}

/**
 * The public side of the docs chat. It runs before the renderer, which has no
 * network access of its own, and it never reads the question.
 *
 * SECURITY: the site, the version and the client key come from the resolved
 * host and the connection, never from the request. Only a public production
 * host gets chat: private docs and previews never reach the API.
 */
export async function handleDocsChatRequest(request: Request, deps: DocsChatRouteDependencies): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  }
  const url = new URL(request.url);
  if (!isSameOriginCall(request, url)) {
    return problem(403, { code: "not_same_origin", title: "This request did not come from this docs site." });
  }
  if (!hasChatContentType(request)) {
    return problem(415, { code: "unsupported_media_type", title: "This request has the wrong content type." });
  }
  if (Number(request.headers.get("content-length")) > DOCS_CHAT_LIMITS.requestBytes) {
    return problem(413, { code: "body_too_large", title: "The question is too long." });
  }

  const resolution = await deps.resolveHost(url.hostname);
  const chat = deps.env.DOCS_CHAT;
  if (!chat || !resolution || !isPublicProduction(resolution) || !(await isChatOn(deps.runtime, resolution))) {
    return chatOff();
  }

  const clientKey = clientIpRateLimitKey(request.headers.get("cf-connecting-ip") ?? "unknown");
  const limited = await isRateLimited(deps.env, clientKey, resolution.siteId);
  if (limited) {
    return problem(
      429,
      { code: "rate_limited", title: "You asked many questions in a short time. Try again in a minute.", retryAfter: RETRY_AFTER_SECONDS },
      { "retry-after": String(RETRY_AFTER_SECONDS) },
    );
  }

  return chat.answer(request.body, {
    siteId: resolution.siteId,
    versionId: resolution.publishedVersionId,
    hostname: url.hostname,
    clientKey,
  });
}

/** `doxa.page` is not on the Public Suffix List, so the check must be same-origin (see try-route). */
function isSameOriginCall(request: Request, url: URL): boolean {
  return request.headers.get("sec-fetch-site") === "same-origin" && request.headers.get("origin") === url.origin;
}

function hasChatContentType(request: Request): boolean {
  const value = request.headers.get("content-type") ?? "";
  return value.split(";", 1)[0]?.trim().toLowerCase() === DOCS_CHAT_CONTENT_TYPE;
}

function isPublicProduction(resolution: DocsDomainResolution): boolean {
  return resolution.accessPolicy === "public" && resolution.renderTarget === "production";
}

/** The published settings decide, so a site that turned chat off never reaches the API. */
async function isChatOn(runtime: Pick<DocsRuntimeRpc, "request">, resolution: DocsDomainResolution): Promise<boolean> {
  const answer = await requestDocsRuntime(
    runtime,
    { resolution: toHostResolution(resolution), operation: "getFeatureConfig" },
    "content",
  );
  if (!answer.ok || typeof answer.data !== "object" || answer.data === null) return false;
  const ai = (answer.data as { ai?: { chat?: unknown } }).ai;
  return ai?.chat === true;
}

/** Both limits count every question; a missing binding limits nothing. */
async function isRateLimited(env: DocsChatRouteEnv, clientKey: string, siteId: string): Promise<boolean> {
  const [client, site] = await Promise.all([
    env.DOCS_CHAT_CLIENT?.limit({ key: clientKey }),
    env.DOCS_CHAT_SITE?.limit({ key: siteId }),
  ]);
  return client?.success === false || site?.success === false;
}

function chatOff(): Response {
  return problem(403, { code: "chat_off", title: "Chat is not available on this site." });
}

function problem(status: number, body: DocsChatProblem, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": DOCS_CHAT_PROBLEM_CONTENT_TYPE,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers,
    },
  });
}
