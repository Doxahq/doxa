# Redirects

A site can send an old path to a new one. The rules are in the site settings
(`doxa.json`), so they change with a branch, a publish and a restore like every
other setting:

```json
{
  "redirects": [
    { "from": "/old-page", "to": "/guides/new-page" },
    { "from": "/v1/*", "to": "/reference/*" }
  ]
}
```

## Rules

- Both paths are paths of the same site, without the base path of a
  [subpath site](docs-subpath.md), a query or a hash.
- A path that ends with `/*` moves everything below it, and the path itself.
  Then `to` ends with `/*` too (the rest of the path stays) or is one page.
- **A page always wins** over a redirect from its path.
- An exact path wins over `/*`, and the longest `/*` path wins over a shorter
  one. Letter case does not matter, but the same case wins.
- The answer is a `308`. The query string stays. When a redirect leads to
  another redirect, the visitor gets one redirect to the last page (at most
  10 steps). Two redirects that lead to each other are an error in the settings.
- A site has at most 1,000 redirects, and `doxa.json` at most 256 KB.

The schema is `packages/site-config/src/schema/redirects.ts`. The matching rules
are `matchDocsRedirect` and `resolveDocsRedirect` in
`packages/site-config/src/redirects.ts`. Every reader uses them.

## Serving

`resolvePage` in `apps/docs-runtime` looks for the home page of a section, then
for the page, then for a redirect, then answers `not_found`. The Vite reader of
the renderer (`vite-runtime-source.ts`) does the same.

- docs-runtime keeps the list. It removes `redirects` from the settings that it
  gives to the renderer, so the list is not in the page data of a visitor.
- A `.md` request for a moved page goes to the `.md` address of the new page.
- A redirected path is not in the pre-render plan. The dispatcher answers a
  redirect with `private, no-store`, so a changed redirect works at once.
- The renderer has its own rule that removes a `/docs` prefix. It applies only
  when the site has no page and no redirect at the full path. A redirect from
  `/docs/old` works, and a redirect from `/old` also works for `/docs/old`.

## Redirects that Doxa adds

When an editor renames or moves a page and its address changes,
`apps/api/src/services/docs-branches/page-redirects.ts` changes the list on the
same branch:

1. Redirects to the old address get the new address.
2. The old address gets a redirect, if the page is published there.
3. A redirect from an address that now has a page goes away.

A deleted page gets no redirect. When the list is full, the edit still works
and no redirect is added. Doxabot generations add no redirects.

A person edits the list in Site settings → Redirects. An agent changes it with
`update_site_settings`; a merge patch replaces the complete list.
