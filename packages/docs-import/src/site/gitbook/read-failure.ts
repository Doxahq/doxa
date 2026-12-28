import type { SiteFetchError } from "../fetcher";
import type { SiteReadResult } from "../site-files";

type Failure = Extract<SiteReadResult, { ok: false }>;

/** Ends a site read with an answer for the person. */
export class ReadFailure extends Error {
  readonly failure: Failure;

  constructor(failure: Failure) {
    super(failure.message);
    this.failure = failure;
  }
}

/** A refusal ends the whole read: a copy with holes would not be the site. */
export function failOnRefusal(answer: SiteFetchError, fallbackHost: string): void {
  if (answer.reason !== "blocked" && answer.reason !== "robots") return;
  const host = URL.canParse(answer.url) ? new URL(answer.url).host : fallbackHost;
  throw new ReadFailure({
    ok: false,
    code: "docs_site_blocked",
    message: `${host} did not let Doxa read its pages. Allow the DoxaImporter user agent on the site, or paste the GitHub link of the docs instead.`,
  });
}

export function unreadable(message: string): ReadFailure {
  return new ReadFailure({ ok: false, code: "docs_site_unreadable", message });
}

export function noIndex(address: string): ReadFailure {
  return unreadable(`${address} has no llms.txt, so Doxa cannot list its pages. Paste the GitHub link of the docs instead.`);
}
