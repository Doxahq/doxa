import type { DocsDomainRoutingStatus } from "@doxahq/contracts";
import {
  DOCS_HEALTH_HEADER,
  DOCS_HEALTH_PATH,
  DOCS_HEALTH_VALUE,
  DOCS_PROXY_TARGET_HEADER,
  docsBasePathOf,
} from "@doxahq/contracts/docs-public-url";

// The probe runs inside the create/refresh request, after the Cloudflare API call.
// Keep the budget short so the API response stays well below the dashboard timeout.
const DEFAULT_ROUTING_CHECK_TIMEOUT_MS = 5_000;

export interface DocsDomainRoutingState {
  status: DocsDomainRoutingStatus;
  httpStatus: number | null;
  error: string | null;
  checkedAt: Date | null;
}

/** A subpath, and the proxy host that the customer's server must send it to. */
export interface SubpathRoute {
  publicUrl: string;
  proxyHostname: string;
}

export interface DocsDomainRoutingProbe {
  /** Whether a hostname whose DNS points here reaches the renderer. */
  check(hostname: string): Promise<DocsDomainRoutingState>;
  /** Whether the customer's server sends a subpath to this site, with its path. */
  checkSubpath(route: SubpathRoute): Promise<DocsDomainRoutingState>;
}

export interface DocsDomainRoutingRequestError {
  hostname: string;
  errorName: string;
  errorMessage: string;
}

interface HttpDocsDomainRoutingProbeOptions {
  fetcher?: typeof fetch;
  timeoutMs?: number;
  now?: () => Date;
  onRequestError?: (error: DocsDomainRoutingRequestError) => void;
}

export class HttpDocsDomainRoutingProbe implements DocsDomainRoutingProbe {
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;
  private readonly now: () => Date;
  private readonly onRequestError: (
    error: DocsDomainRoutingRequestError,
  ) => void;

  constructor(options: HttpDocsDomainRoutingProbeOptions = {}) {
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_ROUTING_CHECK_TIMEOUT_MS;
    this.now = options.now ?? (() => new Date());
    this.onRequestError = options.onRequestError ?? logRoutingRequestError;
  }

  check(hostname: string): Promise<DocsDomainRoutingState> {
    return this.probe(hostname, `https://${hostname}`, getRoutingError);
  }

  checkSubpath(route: SubpathRoute): Promise<DocsDomainRoutingState> {
    return this.probe(
      new URL(route.publicUrl).hostname,
      route.publicUrl,
      (response) => getSubpathRoutingError(response, route),
    );
  }

  /** `describeError` answers null for a response that proves the route. */
  private async probe(
    hostname: string,
    siteUrl: string,
    describeError: (response: Response) => string | null,
  ): Promise<DocsDomainRoutingState> {
    const checkedAt = this.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetcher(`${siteUrl}${DOCS_HEALTH_PATH}`, {
        method: "HEAD",
        redirect: "manual",
        signal: controller.signal,
      });
      const error = describeError(response);
      return {
        status: error === null ? "healthy" : "failed",
        httpStatus: response.status,
        error,
        checkedAt,
      };
    } catch (error) {
      if (!isAbortError(error)) {
        this.onRequestError(toRoutingRequestError(hostname, error));
      }

      return {
        status: "failed",
        httpStatus: null,
        error: isAbortError(error)
          ? "The routing check timed out before the documentation renderer responded."
          : "The routing check could not reach the documentation renderer.",
        checkedAt,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

export function createDocsDomainRoutingProbe(): DocsDomainRoutingProbe {
  return new HttpDocsDomainRoutingProbe();
}

export function createPendingDocsDomainRoutingState(): DocsDomainRoutingState {
  return {
    status: "pending",
    httpStatus: null,
    error: null,
    checkedAt: null,
  };
}

function getRoutingError(response: Response): string | null {
  if (isHealthyRendererResponse(response)) return null;

  if (response.status === 522) {
    return "Cloudflare reached the custom hostname, but the documentation origin returned HTTP 522.";
  }

  if (response.status >= 500) {
    return `The documentation renderer returned HTTP ${response.status}.`;
  }

  return "The hostname responded without the Doxa documentation renderer health response.";
}

/**
 * The answer must name this site's proxy host and the base path. `ok` alone
 * proves nothing: the customer's server can send the path to another Doxa
 * site, and then this site must not take the address.
 */
function getSubpathRoutingError(
  response: Response,
  { publicUrl, proxyHostname }: SubpathRoute,
): string | null {
  const basePath = docsBasePathOf(publicUrl);
  const { hostname } = new URL(publicUrl);
  if (!isHealthyRendererResponse(response)) {
    return describeUnroutedSubpath(response, hostname, basePath);
  }

  const target = response.headers.get(DOCS_PROXY_TARGET_HEADER);
  if (target === `${proxyHostname}${basePath}`) return null;
  if (target === proxyHostname) {
    return `Your proxy removes ${basePath} from the path. It must send the path unchanged.`;
  }
  return `Your proxy sends ${basePath} to another address. It must send it to ${proxyHostname}.`;
}

function describeUnroutedSubpath(
  response: Response,
  hostname: string,
  basePath: string,
): string {
  const location = response.headers.get("location");
  const target =
    location && URL.canParse(location, `https://${hostname}`)
      ? new URL(location, `https://${hostname}`).hostname
      : null;
  if (target && target !== hostname) {
    return `${hostname} redirects to ${target}. Use the address that your site redirects to.`;
  }
  if (response.status >= 500) {
    return `Your site returned HTTP ${response.status} for ${basePath}.`;
  }
  return `Your site answered ${basePath} itself. Add the proxy rule for ${basePath} and all paths below it.`;
}

function isHealthyRendererResponse(response: Response): boolean {
  return (
    response.status === 204 &&
    response.headers.get(DOCS_HEALTH_HEADER) === DOCS_HEALTH_VALUE
  );
}

function toRoutingRequestError(
  hostname: string,
  error: unknown,
): DocsDomainRoutingRequestError {
  return {
    hostname,
    errorName: error instanceof Error ? error.name : "UnknownError",
    errorMessage:
      error instanceof Error
        ? error.message
        : "An unknown request error occurred.",
  };
}

function logRoutingRequestError(error: DocsDomainRoutingRequestError): void {
  console.warn("Docs domain routing request failed.", error);
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}
