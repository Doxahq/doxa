# Docs on a subpath

A site can have its docs on a path of the customer's own site, such as
`https://example.com/docs`. The customer's server proxies that path to the
site's **proxy host**, `{slug}--proxy.doxa.page`. Doxa adds no DNS record and no
certificate.

```
example.com/docs/guide
  → the customer's proxy rule for /docs (the path stays)
  → acme--proxy.doxa.page/docs/guide
  → dispatcher: finds the site, removes /docs
  → cache, saved HTML or renderer, as for every docs host
  → renderer: writes /docs into every link of the page
```

Two words have one meaning in every app:

- the **public** URL is what the visitor sees, with the base path;
- the **inner** path is the path inside the site, without it.

`packages/contracts/src/docs-public-url.ts` holds the shared rules: base path
format, adding and removing it, the proxy host name, and the route check
protocol.

## Product rules

- All plans have it, Free included. A subpath uses one custom domain of the
  plan (`site.custom_domains`), so a Free account has a custom domain or a
  subpath, not both. Count customer domains only with `isCustomerDomainRow()`
  (SQL) or `isCustomerDocsDomainKind()` (TypeScript).
- A site has one subpath. Its row holds the proxy host in the unique
  `hostname` column.
- A working subpath is the one public address of the site. The `doxa.page`
  hostname and every custom domain redirect to it. When its route check fails,
  the other addresses serve pages again. The rules are in
  `apps/api/src/repositories/docs-canonical-domain.ts`.

## Data

| Where | What |
| --- | --- |
| `docs_domains.kind = 'subpath'` | `hostname` is the proxy host, `public_url` is the public URL |
| `docs_prerender_tasks.public_url` | The public URL in the links of that render |
| `DocsDomainResolution.publicUrl` | Only on the proxy host. `hostname` stays the proxy host, so cache keys, purge tags, the hostname map and warm jobs need no subpath rules |
| `DocsDomainResolution.canonicalUrl` | On every other production host of the site: redirect there |
| `DocsHostResolution.siteUrl` | The public URL with the base path. docs-runtime builds canonical links from it, and the renderer reads the base path from it |

The public URL is part of the saved HTML identity, so another base path is
another render. A site at the root of its hostname keeps its old identity.

## Route check

`POST .../docs-domains/{id}/refresh` and the cron call
`https://example.com/docs/.well-known/doxa-health` with `HEAD`. The dispatcher
answers it on every proxy host, before the hostname lookup, with
`x-doxa-proxy-target: acme--proxy.doxa.page/docs`: the proxy host and the base
path that arrived.

The check passes only when this value names the site's own proxy host and the
base path. It is the proof of ownership: only the owner of `example.com` can
make `/docs` reach this site. So `public_url` is not unique, and nobody can
block an address that they do not own. The error text tells the customer what to
fix: no rule, a removed path, another site, or a redirect such as
`example.com` to `www.example.com`.

The resolver answers for the proxy host only after the first check passes. A
later failure keeps it `verified`, so readers who still arrive get their pages.

## Dispatcher

`apps/docs-dispatcher/src/proxy-host.ts` translates at the edge, and the code
between sees a normal docs host:

- `toInnerRequest` removes the base path, changes the public `Origin` to the
  inner one, and puts the visitor's address in `cf-connecting-ip`;
- `withPublicLocation` points redirects to the public address.

Rules that differ on a proxy host:

| Rule | Why |
| --- | --- |
| Never redirects to the canonical address | The customer's proxy calls it, so a redirect loops |
| No HSTS | It would replace the policy of the customer's whole host |
| Never `noindex` | The header passes through the proxy and removes the docs from search engines |
| Limits by forwarded visitor address, plus `DOCS_PROXY_SITE_LIMITER` per site | All visitors can arrive from one address: every Cloudflare Worker in another zone sends the same `cf-connecting-ip`. A client that calls the proxy host itself can forge the forwarded address, so the site limit is the backstop |
| Client files come from the `ASSETS` binding | `/docs/assets/…` matches no static file |
| Search runs in the browser | The search gateway finds a site by the page's origin, which is the customer's site |
| A failed hostname lookup answers 503 | Only the lookup knows the base path |

## Renderer

One build serves every site, so the base path belongs to the request:

- `src/runtime/start-handler.ts` gives TanStack Start the public URL. Code
  before it, such as Markdown and asset routes, sees the inner path.
- `src/lib/base-path-rewrite.ts` keeps the base path out of routes, loaders and
  `useLocation`. Use the router's links, and they are right.
- `src/lib/base-path.ts`: code that writes a URL itself (an image source, a
  `fetch`, a plain `<a>`) must call `withBasePath`. The browser reads the base
  path from `<html data-base-path>`.
- Vite builds with `base: ""`, so lazy chunks load next to their importer. Use
  `buildFileUrl` for a `?url` import.
- `src/start.ts` adds the base path to server function calls.

On a subpath the docs share browser storage with the customer's site. Prefix
every new storage key with `doxa:`.

## Customer setup

The dashboard shows the proxy rule for Vercel, Cloudflare Workers and Nginx
(`apps/web/src/lib/dashboard/subpath-setup-guides.ts`). Every rule must send the
path unchanged, use the proxy host as `Host`, and send `X-Forwarded-For`.

Limits to tell a customer:

- Crawlers read `robots.txt` only at the root of a domain. The dashboard shows
  the sitemap line to add.
- A CSP header that the customer's site adds to `/docs` applies together with
  ours, and can block our scripts.

## Local development

`pnpm dev` has no dispatcher, so it serves no subpath. The dispatcher tests
(`tests/proxy-host-gateway.test.ts`) cover the gateway order. The SQL rules have
an opt-in Postgres test: migrate an empty database and set
`DOCS_SUBPATH_TEST_DATABASE_URL`
(`apps/api/tests/repositories/docs-subpath.integration.test.ts`).

## Rollout

1. Run migration `0055_docs_subpath` before the API deploy. It only adds an enum
   value and two nullable columns.
2. Deploy as one release. The hostname map and host cache formats increase, so
   the first requests of each host read the resolver again.
3. Turn nothing on: a site has a subpath only after a customer adds one.
