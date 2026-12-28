import type { SiteBytesResult, SiteReaderRpc, SiteTextResult } from "@doxahq/docs-import/site";
import { WorkerEntrypoint } from "cloudflare:workers";

import { serveDirectory } from "./directory";
import type { SiteReaderEnv } from "./env";
import { SITE_READER_LIMITS } from "./limits";
import { readFiles, readTexts, type ReaderDeps } from "./reader";
import { RobotsCache } from "./robots/cache";
import { loadSigningKey } from "./signing/signing-key";
import { requestSignatureHeaders } from "./signing/web-bot-auth";

const robotsCache = new RobotsCache({ ttlMs: SITE_READER_LIMITS.robotsTtlMs, maxOrigins: SITE_READER_LIMITS.robotsOrigins });

/**
 * The only code that opens the pages of a docs site that a person names, for
 * the import. It has no bindings and no public route except the key
 * directory. The API on ECS must never open such an address itself, because
 * its metadata address returns the credentials of the task role.
 */
export class SiteReader extends WorkerEntrypoint<SiteReaderEnv> implements SiteReaderRpc {
  async readText(urls: string[]): Promise<SiteTextResult[]> {
    return readTexts(urls, await readerDeps(this.env));
  }

  async readBytes(urls: string[]): Promise<SiteBytesResult[]> {
    return readFiles(urls, await readerDeps(this.env));
  }
}

async function readerDeps(env: SiteReaderEnv): Promise<ReaderDeps> {
  const key = await loadSigningKey(env);
  return {
    fetch: (request) => fetch(request),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    sign: async (url) => (key ? requestSignatureHeaders(key, url, nowSeconds()) : {}),
    robotsCache,
  };
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export default {
  async fetch(request: Request, env: SiteReaderEnv): Promise<Response> {
    return serveDirectory(request, await loadSigningKey(env), nowSeconds());
  },
} satisfies ExportedHandler<SiteReaderEnv>;
