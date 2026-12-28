import { vi } from "vitest";

import { ByteBudget } from "../../src/byte-budget";
import type { FetchDeps, FetchOneOptions } from "../../src/fetch-one";
import { RobotsCache } from "../../src/robots/cache";
import type { ReaderDeps } from "../../src/reader";

export type Route = (request: Request) => Response | Promise<Response>;

/** A fetch that answers from `route` and keeps every request it got. */
export function fakeFetch(route: Route) {
  const requests: Request[] = [];
  const fetch = vi.fn(async (request: Request) => {
    requests.push(request);
    return route(request);
  });
  return { fetch, requests, urls: () => requests.map((request) => request.url) };
}

export const NOW = Date.parse("2026-12-27T12:00:00Z");

export function fetchDeps(fetch: FetchDeps["fetch"], overrides: Partial<FetchDeps> = {}): FetchDeps & { sleep: ReturnType<typeof vi.fn> } {
  return {
    fetch,
    now: () => NOW,
    sign: async () => ({}),
    ...overrides,
    sleep: vi.fn(async () => undefined),
  };
}

export function readerDeps(fetch: FetchDeps["fetch"], overrides: Partial<ReaderDeps> = {}): ReaderDeps {
  return {
    ...fetchDeps(fetch),
    robotsCache: new RobotsCache({ ttlMs: 600_000, maxOrigins: 500 }),
    ...overrides,
  };
}

export function textOptions(overrides: Partial<FetchOneOptions> = {}): FetchOneOptions {
  return {
    kind: "text",
    limit: 8 * 1024 * 1024,
    overLimit: "fail",
    budget: new ByteBudget(24 * 1024 * 1024),
    allowedByRobots: async () => true,
    ...overrides,
  };
}

/** A body that arrives in `chunks` chunks of `size` bytes, and counts what the reader pulled. */
export function chunkedBody(chunks: number, size: number) {
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled >= chunks) {
        controller.close();
        return;
      }
      pulled += 1;
      controller.enqueue(new Uint8Array(size).fill(97));
    },
  });
  return { stream, pulled: () => pulled };
}

export function html(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } });
}

export const robotsNotFound = () => new Response("not found", { status: 404 });
