/** The kinds of read. `robots` is the robots.txt of an origin. */
export type ReadKind = "text" | "bytes" | "robots";

export const SITE_READER_USER_AGENT = "DoxaImporter/1.0 (+https://doxa.so/importer)";
/** The product token that robots.txt groups name. */
export const ROBOTS_PRODUCT_TOKEN = "doxaimporter";

/**
 * HTML first, as a browser asks. Mintlify and GitBook answer a request that
 * prefers Markdown with a Markdown copy of the page, which lacks the page data
 * that the readers use. A `.md` or `llms.txt` address sends Markdown anyway.
 *
 * Images: only the types that Doxa stores. An image CDN such as the one of
 * Mintlify sends AVIF when the header names it at all, even with `q=0`.
 */
const ACCEPT: Record<ReadKind, string> = {
  text: "text/html, application/xhtml+xml, application/xml;q=0.9, text/xml;q=0.9, text/markdown;q=0.8, text/plain;q=0.8, */*;q=0.1",
  bytes: "image/webp, image/png, image/jpeg, image/gif, image/svg+xml, image/*;q=0.8, */*;q=0.1",
  robots: "text/plain, */*;q=0.1",
};

/** New headers for every request: never a cookie, a credential or a header of an earlier answer. */
export function requestHeaders(kind: ReadKind, signature: Readonly<Record<string, string>>): Headers {
  const headers = new Headers({ "user-agent": SITE_READER_USER_AGENT, accept: ACCEPT[kind] });
  for (const [name, value] of Object.entries(signature)) headers.set(name, value);
  return headers;
}
