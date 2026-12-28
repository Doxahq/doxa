import { SITE_READER_BATCH, type SiteFetcher, type SiteTextResult } from "../fetcher";

/** Reads text pages in batches of `SITE_READER_BATCH`, one batch at a time, in the order of `urls`. */
export async function readTextBatches(fetcher: SiteFetcher, urls: readonly string[]): Promise<SiteTextResult[]> {
  const results: SiteTextResult[] = [];
  for (let at = 0; at < urls.length; at += SITE_READER_BATCH) {
    const batch = urls.slice(at, at + SITE_READER_BATCH);
    const answers = await fetcher.text(batch);
    batch.forEach((url, index) => results.push(answers[index] ?? { ok: false, url, status: null, reason: "no_answer" }));
  }
  return results;
}
