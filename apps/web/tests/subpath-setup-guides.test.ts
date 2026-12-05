import { describe, expect, test, vi } from "vitest"

import {
  createSubpathSetupGuides,
  subpathSitemapLine,
  SUBPATH_SETUP_GUIDE_IDS,
} from "~/lib/dashboard/subpath-setup-guides"

const PROXY_HOST = "acme--proxy.doxa.page"
const guides = createSubpathSetupGuides({
  publicUrl: "https://example.com/docs",
  proxyHostname: PROXY_HOST,
})
const ruleOf = (id: string, from = guides) => from.find((guide) => guide.id === id)?.rule?.code ?? ""

describe("subpath setup guides", () => {
  test("cover every kind of server", () => {
    expect(guides.map((guide) => guide.id)).toEqual([...SUBPATH_SETUP_GUIDE_IDS])
  })

  test("the Vercel rewrites keep the path", () => {
    expect(JSON.parse(ruleOf("vercel"))).toEqual({
      rewrites: [
        { source: "/docs", destination: `https://${PROXY_HOST}/docs` },
        { source: "/docs/:path*", destination: `https://${PROXY_HOST}/docs/:path*` },
      ],
    })
  })

  test("the Nginx location matches the path and everything below it, and nothing else", () => {
    const nginx = ruleOf("nginx", createSubpathSetupGuides({ publicUrl: "https://example.com/help.center", proxyHostname: PROXY_HOST }))
    const pattern = new RegExp(/location ~ (\S+) \{/.exec(nginx)?.[1] ?? "never")

    expect(pattern.test("/help.center")).toBe(true)
    expect(pattern.test("/help.center/guide")).toBe(true)
    expect(pattern.test("/help.center-old")).toBe(false)
    expect(pattern.test("/helpXcenter")).toBe(false)
    // A URI after the host would make Nginx drop the path.
    expect(nginx).toContain(`proxy_pass https://${PROXY_HOST};`)
  })

  /** Runs the code that a customer pastes. */
  test("the Cloudflare Worker sends only the docs to Doxa, with the visitor's address", async () => {
    const calls: Request[] = []
    const fetchMock = vi.fn(async (input: Request) => {
      calls.push(input)
      return new Response("ok")
    })
    const source = ruleOf("cloudflare").replace("export default", "return")
    const worker = new Function("fetch", source)(fetchMock) as {
      fetch(request: Request): Promise<Response>
    }
    const visit = (path: string) =>
      worker.fetch(new Request(`https://example.com${path}`, { headers: { "cf-connecting-ip": "203.0.113.9" } }))

    await visit("/docs/guide?tab=npm")
    await visit("/docs")
    await visit("/docs-old")

    expect(calls.map((request) => request.url)).toEqual([
      `https://${PROXY_HOST}/docs/guide?tab=npm`,
      `https://${PROXY_HOST}/docs`,
      "https://example.com/docs-old",
    ])
    expect(calls[0]?.headers.get("x-forwarded-for")).toBe("203.0.113.9")
  })

  test("the sitemap line names the public URL", () => {
    expect(subpathSitemapLine("https://example.com/docs")).toBe("Sitemap: https://example.com/docs/sitemap.xml")
  })
})
