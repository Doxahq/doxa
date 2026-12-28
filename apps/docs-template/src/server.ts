import { preparePublicDocsRouteData } from "@/src/runtime/prerender-renderer";
import {
  startRendererTiming,
  type RendererTiming,
  type RendererTimingPhase,
} from "@/src/runtime/renderer-timing";
import type { DocsRequestContext } from "@/src/runtime/request-context";
import { handleWithStart } from "@/src/runtime/start-handler";
import { readRendererSiteUrl } from "@/src/runtime/site-url";
import type {
  DoxaDocsRuntimeSource,
  RuntimeRouteData,
} from "@/src/runtime/runtime-source";
import {
  isNoPublishedDocsError,
  RENDERER_ERROR_HEADER,
  RENDERER_PROPS_MISSING_CODE,
  RendererPropsMissingError,
} from "@/src/runtime/runtime-source-error";
import {
  createConfiguredRuntimeSource,
  createDispatcherRuntimeSource,
  readRendererRequestScope,
  type RendererWorkerEnv,
} from "@/src/runtime/runtime-source-selection";
import { loadSiteConfig } from "@/src/site-config/load-site-config";
import {
  docsAssetNameFromUrlPath,
  docsAssetVersionFromUrl,
} from "@doxahq/contracts/docs-assets";
import { readDocsImportPreviewHeader } from "@doxahq/contracts/docs-import-preview";
import type { PublicDocsRouteDataV1 } from "@doxahq/contracts/docs-prerender";
import {
  normalizePublicDocsPathname,
  parsePublicDocsRouteDataV1,
  sha256Schema,
} from "@doxahq/contracts/docs-prerender";
import { WorkerEntrypoint } from "cloudflare:workers";

import { getAccessGateResponse } from "@/src/lib/access-gate";
import { noPublishedDocsResponse } from "@/src/lib/no-published-docs";
import { tryRawMarkdownResponse } from "@/src/lib/raw-markdown";
import { getRendererHealthResponse } from "@/src/lib/renderer-health";
import { getRedirectResponse } from "@/src/lib/request-redirects";

interface RenderPreparedDocsRequestInput {
  runtimeSource: DoxaDocsRuntimeSource;
  pathname: string;
  routeData: PublicDocsRouteDataV1;
  renderId: string;
  /** The public URL of the site, with its base path if it has one. */
  siteUrl?: string | undefined;
}

export async function renderPreparedDocsRequest(
  request: Request,
  input: RenderPreparedDocsRequestInput
): Promise<Response> {
  const context: DocsRequestContext = {
    siteConfig: await loadSiteConfig(input.runtimeSource),
    delivery: {
      mode: "public-production",
      renderId: input.renderId,
      schemaVersion: 1,
    },
    preparedRoute: { pathname: input.pathname, data: input.routeData },
    runtimeSource: input.runtimeSource,
    runtimeSourceMode: "binding",
  };
  return handleWithStart(request, context, input.siteUrl);
}

interface PrepareRouteInput {
  pathname: string;
}

interface RenderRouteInput extends PrepareRouteInput {
  requestUrl: string;
  renderId: string;
  routeData: unknown;
}

/** Private RPC entrypoint used only by the pre-render Worker and dispatcher. */
export class DocsPrerenderRenderer extends WorkerEntrypoint<RendererWorkerEnv> {
  async prepare(input: PrepareRouteInput): Promise<PublicDocsRouteDataV1> {
    const pathname = normalizePublicDocsPathname(input.pathname);
    return preparePublicDocsRouteData(this.getRuntimeSource(), pathname);
  }

  async render(input: RenderRouteInput): Promise<Response> {
    const pathname = normalizePublicDocsPathname(input.pathname);
    const url = new URL(input.requestUrl);
    if (
      url.protocol !== "https:" ||
      url.pathname !== pathname ||
      url.search ||
      url.hash
    ) {
      throw new Error("The private render request URL is invalid.");
    }
    if (!/^[a-f0-9]{64}$/.test(input.renderId)) {
      throw new Error("The private render identity is invalid.");
    }
    return renderPreparedDocsRequest(
      new Request(url, { headers: { accept: "text/html" } }),
      {
        runtimeSource: this.getRuntimeSource(),
        pathname,
        routeData: parsePublicDocsRouteDataV1(input.routeData),
        renderId: input.renderId,
        siteUrl: readRendererSiteUrl({
          env: this.env,
          requestScope: readRendererRequestScope(this.ctx.props),
        }),
      }
    );
  }

  private getRuntimeSource(): DoxaDocsRuntimeSource {
    const source = withPropsMissingLog("DocsPrerenderRenderer", () =>
      createDispatcherRuntimeSource(this.env, {
        requestScope: readRendererRequestScope(this.ctx.props),
      })
    );
    if (!source) {
      throw new Error("The private renderer requires a pinned content source.");
    }
    return source;
  }
}

const server = {
  async fetch(
    request: Request,
    env?: RendererWorkerEnv,
    ctx?: ExecutionContext
  ): Promise<Response> {
    try {
      return await handleDocsRequest(request, env, ctx);
    } catch (error) {
      // A host without published docs is a missing page, not a failure.
      // Every other error still reaches the platform as a 5xx.
      if (isNoPublishedDocsError(error)) {
        return noPublishedDocsResponse(request);
      }
      if (error instanceof RendererPropsMissingError) {
        logRendererPropsMissing("fetch");
        return rendererPropsMissingResponse();
      }
      throw error;
    }
  },
};

/**
 * Logs a renderer call without its request scope. The dispatcher logs the
 * same code with the site; this log shows the isolate saw it.
 */
function logRendererPropsMissing(entrypoint: string): void {
  console.error(
    JSON.stringify({ event: RENDERER_PROPS_MISSING_CODE, entrypoint })
  );
}

function withPropsMissingLog<T>(entrypoint: string, create: () => T): T {
  try {
    return create();
  } catch (error) {
    if (error instanceof RendererPropsMissingError) {
      logRendererPropsMissing(entrypoint);
    }
    throw error;
  }
}

/** A 5xx with no content. The code tells the dispatcher why. */
function rendererPropsMissingResponse(): Response {
  return new Response("The renderer request has no scope.", {
    status: 500,
    headers: {
      "cache-control": "private, no-store",
      "content-type": "text/plain; charset=utf-8",
      [RENDERER_ERROR_HEADER]: RENDERER_PROPS_MISSING_CODE,
    },
  });
}

async function handleDocsRequest(
  request: Request,
  env?: RendererWorkerEnv,
  ctx?: ExecutionContext
): Promise<Response> {
  const { host, hostname, pathname } = new URL(request.url);
  const requestScope = readRendererRequestScope(ctx?.props);
  // Only a dispatcher-pinned render reports its timing: the dispatcher reads
  // the header and removes it. The shared renderer resolves by hostname.
  const timing =
    requestScope || env?.DOXA_DOCS_CONTENT_RESOLUTION
      ? startRendererTiming()
      : undefined;
  const runtimeSource = createDispatcherRuntimeSource(env, {
    requestScope,
    hostname,
    wrapContent: timing?.wrapContent,
  });

  const health = getRendererHealthResponse(request);
  if (health) return health;

  const redirect = getRedirectResponse(request);
  if (redirect && !(await siteAnswersPath(pathname, runtimeSource, host))) {
    return redirect;
  }

  const gate = await getAccessGateResponse(request);
  if (gate) return gate;

  // Vite development only. The build removes this branch and its module.
  if (import.meta.env.DEV) {
    const { isLocalSearchRequest, localSearchResponse } = await import(
      "@/src/lib/search/local-search-routes"
    );
    if (isLocalSearchRequest(pathname)) {
      return localSearchResponse(
        request,
        runtimeSource ??
          (await createConfiguredRuntimeSource(process.env, host))
      );
    }
  }

  if (pathname.startsWith("/_doxa/assets/")) {
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response(null, { status: 405 });
    const hash = sha256Schema.safeParse(
      pathname.slice("/_doxa/assets/".length)
    );
    if (!hash.success) return new Response(null, { status: 404 });
    // This branch runs before TanStack Start, so the platform source cannot
    // read the host from a Start request context. Pass it from the request.
    // `host` keeps the port, like `getRequestHost` on the page render path.
    const source =
      runtimeSource ?? (await createConfiguredRuntimeSource(process.env, host));
    const response =
      (await source.getAsset?.(hash.data)) ??
      new Response(null, { status: 404 });
    return request.method === "HEAD" ? new Response(null, response) : response;
  }

  const versionAsset = await tryVersionAssetResponse(
    request,
    runtimeSource,
    host
  );
  if (versionAsset) return versionAsset;

  const rawMarkdown = await tryRawMarkdownResponse(pathname, runtimeSource);
  if (rawMarkdown) return rawMarkdown;

  const context: DocsRequestContext = runtimeSource
    ? {
        runtimeSource,
        runtimeSourceMode: "binding",
        ...getTrustedDeliveryContext(request),
      }
    : {};
  // From the dispatcher only: it removes this header from visitors' requests.
  const importPreview = readDocsImportPreviewHeader(request.headers);
  if (importPreview) context.importPreview = importPreview;
  if (
    runtimeSource &&
    request.method === "GET" &&
    request.headers.get("accept")?.includes("text/html")
  ) {
    const preloadPageGrammars = startServerHighlighter();
    const route = await measurePhase(timing, "routeDataMs", async () =>
      runtimeSource.getRouteData?.(pathname)
    );
    preloadPageGrammars(route);
    context.siteConfig = await measurePhase(timing, "siteConfigMs", () =>
      loadSiteConfig(runtimeSource, route)
    );
  }
  const response = await handleWithStart(
    request,
    context,
    readRendererSiteUrl({ env, requestScope, headers: request.headers })
  );
  return timing ? timing.attach(response) : response;
}

/**
 * Starts the server highlighter while the content request is in flight: it
 * does not depend on the content. The module is imported here, not at the
 * top, so its evaluation also overlaps the request instead of the isolate
 * start. The returned function starts loading the page's code grammars once
 * the route data is known, before the route loader parses the page.
 */
function startServerHighlighter(): (
  route: RuntimeRouteData | undefined
) => void {
  const highlighter = import("@/src/runtime/server-highlighter");
  highlighter
    .then((module) => module.warmServerHighlighter())
    .catch(() => undefined);

  return (route) => {
    if (!route || !("page" in route) || !route.page) return;
    const { body } = route.page;
    highlighter
      .then((module) => module.preloadServerHighlighterLanguages(body))
      .catch(() => undefined);
  };
}

function measurePhase<T>(
  timing: RendererTiming | undefined,
  phase: RendererTimingPhase,
  operation: () => Promise<T>
): Promise<T> {
  return timing ? timing.measure(phase, operation) : operation();
}

/**
 * True when the site itself has something at a path below `/docs`: a page, or
 * a redirect of its owner. It then wins over the rule that drops the prefix.
 */
async function siteAnswersPath(
  pathname: string,
  runtimeSource: DoxaDocsRuntimeSource | null | undefined,
  host: string
): Promise<boolean> {
  if (pathname.startsWith("/docs/assets/")) return false;
  const source =
    runtimeSource ?? (await createConfiguredRuntimeSource(process.env, host));
  return (await source.resolvePage(pathname)).type !== "not_found";
}

/**
 * An image of the served version at `/assets/{name}`. A miss falls through,
 * so a renderer file of the same shape still reaches the normal pipeline.
 */
async function tryVersionAssetResponse(
  request: Request,
  runtimeSource: DoxaDocsRuntimeSource | null | undefined,
  host: string
): Promise<Response | null> {
  const url = new URL(request.url);
  const name = docsAssetNameFromUrlPath(url.pathname);
  if (!name || (request.method !== "GET" && request.method !== "HEAD"))
    return null;
  const source =
    runtimeSource ?? (await createConfiguredRuntimeSource(process.env, host));
  const response = await source.getVersionAsset?.(
    name,
    docsAssetVersionFromUrl(url)
  );
  if (!response || response.status === 404) return null;
  return request.method === "HEAD" ? new Response(null, response) : response;
}

function getTrustedDeliveryContext(
  request: Request
): Pick<DocsRequestContext, "delivery"> | Record<string, never> {
  const renderId = request.headers.get("x-doxa-internal-render-id")?.trim();
  if (!renderId || !/^[a-f0-9]{64}$/.test(renderId)) return {};
  return {
    delivery: {
      mode: "public-production",
      renderId,
      schemaVersion: 1,
    },
  };
}

export default server;
