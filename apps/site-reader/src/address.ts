import { SITE_READER_LIMITS } from "./limits";

// The last label has letters only, so an IP address never passes.
const PUBLIC_HOSTNAME = /^(?:[a-z0-9_-]+\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
const PRIVATE_SUFFIX = /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|private|invalid|test|example|onion|arpa|home\.arpa)$/;

/**
 * The address as a URL when the reader may open it, else null: `https:`
 * only, no user or password, no port, and a public DNS name. A redirect
 * target passes the same check. `global_fetch_strictly_public` also stops a
 * public name that resolves to a private address.
 */
export function readableUrl(input: string | URL): URL | null {
  const text = typeof input === "string" ? input : input.href;
  if (text.length > SITE_READER_LIMITS.urlLength) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;
  const { hostname } = url;
  if (hostname.length > 253 || !PUBLIC_HOSTNAME.test(hostname) || PRIVATE_SUFFIX.test(hostname)) return null;
  url.hash = "";
  return url;
}
