import {
  SITE_READER_BATCH,
  type SiteBytesResult,
  type SiteFetcher,
  type SiteReaderRpc,
  type SiteTextResult,
} from "@doxahq/docs-import/site";
import type { Env } from "../../env";
import { DocsImportError } from "./errors";
import type { LivePage } from "./live-page-fetch";

/**
 * The pages of a live docs site, read by the `doxa-site-reader` Worker. The
 * API never opens an address that a person chose: on ECS the metadata
 * address returns the credentials of the task role.
 */
export function siteFetcherOf(env: Pick<Env, "SITE_READER">): SiteFetcher {
  const reader = env.SITE_READER;
  if (!reader) return unavailableFetcher;
  return {
    text: (urls) => inBatches(urls, (batch) => reader.readText(batch)),
    bytes: (urls) => readBytes(reader, urls),
  };
}

/** One page as the comparison and the sitemap reader take it. */
export function livePageReader(fetcher: SiteFetcher): (url: string) => Promise<LivePage> {
  return async (url) => {
    const [result] = await fetcher.text([url]);
    if (!result) return { ok: false, status: null };
    return result.ok ? { ok: true, url: result.finalUrl, body: result.body } : { ok: false, status: result.status };
  };
}

/**
 * One call carries at most 24 MB of bodies, so a batch of large images
 * answers `too_large` for some of them. Each such image gets a call of its
 * own, where `too_large` means that the file itself is too large.
 */
async function readBytes(reader: SiteReaderRpc, urls: readonly string[]): Promise<SiteBytesResult[]> {
  const results = await inBatches(urls, (batch) => reader.readBytes(batch));
  return Promise.all(
    results.map(async (result, index) => {
      if (result.ok || result.reason !== "too_large") return result;
      const [alone] = await reader.readBytes([urls[index]!]);
      return alone ?? result;
    }),
  );
}

async function inBatches<Result>(urls: readonly string[], read: (batch: string[]) => Promise<Result[]>): Promise<Result[]> {
  const results: Result[] = [];
  for (let at = 0; at < urls.length; at += SITE_READER_BATCH) {
    const batch = urls.slice(at, at + SITE_READER_BATCH);
    const answers = await read(batch);
    if (answers.length !== batch.length) throw new Error("The site reader answered with another number of results.");
    results.push(...answers);
  }
  return results;
}

/** Without the Worker no site is read, also not by a direct fetch. */
const unavailableFetcher: SiteFetcher = {
  text: (): Promise<SiteTextResult[]> => Promise.reject(unavailable()),
  bytes: (): Promise<SiteBytesResult[]> => Promise.reject(unavailable()),
};

function unavailable(): DocsImportError {
  console.error("The SITE_READER binding is missing, so Doxa cannot read docs sites.");
  return new DocsImportError("docs_site_unreadable", "Doxa cannot read docs sites right now. Try again later, or paste the GitHub link of the docs.");
}
