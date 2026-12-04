import { docsBasePathOf } from "@doxahq/contracts/docs-public-url"

/**
 * The proxy rule that a customer adds to their own site, so that
 * `https://example.com/docs` shows the docs. Every rule does the same three
 * things: it sends the path and everything below it unchanged, it calls the
 * proxy host under its own name, and it passes the visitor's address on,
 * because the chat and traffic limits count each visitor.
 */

export const SUBPATH_SETUP_GUIDE_IDS = ["vercel", "cloudflare", "nginx", "other"] as const
export type SubpathSetupGuideId = (typeof SUBPATH_SETUP_GUIDE_IDS)[number]

export interface SubpathSetupGuide {
  id: SubpathSetupGuideId
  label: string
  steps: readonly string[]
  /** The rule to copy, and the file or place it belongs in. */
  rule: { place: string; code: string } | null
}

export interface SubpathRoute {
  publicUrl: string
  /** The site's host at Doxa, such as `acme--proxy.doxa.page`. */
  proxyHostname: string
}

export function createSubpathSetupGuides(route: SubpathRoute): readonly SubpathSetupGuide[] {
  const { hostname } = new URL(route.publicUrl)
  const basePath = docsBasePathOf(route.publicUrl)
  const { proxyHostname } = route

  return [
    {
      id: "vercel",
      label: "Vercel",
      steps: [
        `Add these rewrites to the project that serves ${hostname}. If the file has rewrites, put these first.`,
        "Deploy the project.",
      ],
      rule: { place: "vercel.json", code: vercelRule(basePath, proxyHostname) },
    },
    {
      id: "cloudflare",
      label: "Cloudflare",
      steps: [
        "Create a Worker with this code in the Cloudflare account of your domain.",
        `Add the route ${hostname}${basePath}* to the Worker.`,
      ],
      rule: { place: "Worker", code: cloudflareRule(basePath, proxyHostname) },
    },
    {
      id: "nginx",
      label: "Nginx",
      steps: [
        `Add this location to the server block of ${hostname}.`,
        "Reload Nginx.",
      ],
      rule: { place: "nginx.conf", code: nginxRule(basePath, proxyHostname) },
    },
    {
      id: "other",
      label: "Other",
      steps: [
        `Proxy ${basePath} and all paths below it to https://${proxyHostname}. Do not use a redirect.`,
        "Send the path unchanged. Do not remove the first part of it.",
        `Send ${proxyHostname} as the Host header, not ${hostname}.`,
        "Send the visitor's IP address in the X-Forwarded-For header.",
      ],
      rule: null,
    },
  ]
}

/** The line for the customer's own robots.txt: crawlers read that file only at the root of a domain. */
export function subpathSitemapLine(publicUrl: string): string {
  return `Sitemap: ${publicUrl}/sitemap.xml`
}

function vercelRule(basePath: string, proxyHostname: string): string {
  const destination = `https://${proxyHostname}${basePath}`
  return JSON.stringify(
    {
      rewrites: [
        { source: basePath, destination },
        { source: `${basePath}/:path*`, destination: `${destination}/:path*` },
      ],
    },
    null,
    2,
  )
}

function cloudflareRule(basePath: string, proxyHostname: string): string {
  return `const BASE_PATH = ${JSON.stringify(basePath)};
const DOCS_HOST = ${JSON.stringify(proxyHostname)};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const isDocs =
      url.pathname === BASE_PATH || url.pathname.startsWith(BASE_PATH + "/");
    if (!isDocs) return fetch(request);

    url.hostname = DOCS_HOST;
    const docsRequest = new Request(url, request);
    const visitorIp = request.headers.get("cf-connecting-ip");
    if (visitorIp) docsRequest.headers.set("x-forwarded-for", visitorIp);
    return fetch(docsRequest, { redirect: "manual" });
  },
};`
}

function nginxRule(basePath: string, proxyHostname: string): string {
  return `location ~ ^${escapeRegExp(basePath)}(/|$) {
  proxy_pass https://${proxyHostname};
  proxy_ssl_server_name on;
  proxy_http_version 1.1;
  proxy_set_header Host ${proxyHostname};
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_buffering off;
}`
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}
