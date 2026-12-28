/**
 * How a site reader gets pages: always through this interface, never with
 * `fetch`. In production the `doxa-site-reader` Worker sends the requests, so
 * the API never opens an address that a person chose. Tests use a fake.
 */
export interface SiteFetcher {
  /** Reads text pages, in the order of `urls`. It never rejects because of one page. */
  text(urls: readonly string[]): Promise<SiteTextResult[]>;
  /** Reads files such as images, in the order of `urls`. */
  bytes(urls: readonly string[]): Promise<SiteBytesResult[]>;
}

/** Why a site did not send a page. */
export type SiteFetchFailure =
  /** 404 or 410. */
  | "not_found"
  /** A bot challenge, a captcha, or a 401, 403 or 429 refusal. */
  | "blocked"
  /** The robots.txt of the site forbids the reader. */
  | "robots"
  /** Larger than the limit of its kind. */
  | "too_large"
  /** No answer in time, a network error, or a redirect to a place that the reader does not follow. */
  | "no_answer"
  /** Another answer that is not 200. */
  | "http_error";

export type SiteFetchError = { ok: false; url: string; status: number | null; reason: SiteFetchFailure };

/** `url` is the requested address. `finalUrl` is the one that answered, after redirects. */
export type SiteTextResult = { ok: true; url: string; finalUrl: string; contentType: string | null; body: string } | SiteFetchError;

export type SiteBytesResult = { ok: true; url: string; finalUrl: string; contentType: string | null; bytes: Uint8Array } | SiteFetchError;

/**
 * The RPC entrypoint `SiteReader` of the `doxa-site-reader` Worker. The API
 * calls it through a service binding, or through the bridge on the Node
 * origin. At most `SITE_READER_BATCH` addresses a call.
 */
export interface SiteReaderRpc {
  readText(urls: string[]): Promise<SiteTextResult[]>;
  readBytes(urls: string[]): Promise<SiteBytesResult[]>;
}

export const SITE_READER_BATCH = 16;
