# Docs Import

**Status:** Implemented 2026-12-24; site import added 2026-12-27. Not deployed.

Doxa turns GitBook or Mintlify docs into a Doxa site. It uses no AI: the same
source always gives the same site. A person pastes the address of the live
docs, and Doxa reads the published site with no GitHub step. A GitHub link
still imports the repository, and gives "Sync again" from the source files.
The parts are:

| Part | Where |
|---|---|
| Contract, limits, error codes | `packages/contracts/src/docs-import.ts` |
| Converter, without I/O | `packages/docs-import` (`convertDocs`) |
| Site readers, without direct I/O | `packages/docs-import/src/site` (`readGitbookSite`, `readMintlifySite`, `lookupDocsSite`) |
| Requests to live sites | `apps/site-reader` (Worker `doxa-site-reader`), see [Site reader](site-reader.md) |
| Comparison of two pages, without I/O | `packages/docs-import/src/compare` (`comparePages`) |
| Import job and services | `apps/api/src/services/docs-import` |
| SQL | `apps/api/src/repositories/docs-imports.ts`, `docs-import-publications.ts` |
| Routes | `apps/api/src/routes/docs-imports.ts` |
| Sandboxes for the converter and the comparer | `apps/api/src/runtime/node/docs-import` |
| Dashboard and preview page | `apps/web/src/components/docs-import`, `components/dashboard/import` |

## The content does not change

The import copies the content. It does not improve it.

- **Same as the source:** words, order, code, links, images and their sizes,
  columns, callout types, tabs, icons and tables. A page keeps its address.
- **Same menu:** every tab of the old site is a Doxa section, with the same
  label and the same pages in the same order. The tab with the home page is
  the default section. A tab keeps its path as its slug when all its pages sit
  below one path that no other tab uses, else it takes a slug of its title
  (`tabSectionSlugs`). A single anchor or product around the tabs is unwrapped,
  as Mintlify shows its tabs in the top bar. The renderer puts a page in the
  tab whose navigation lists it, so the pages keep their addresses (see "The
  Section Of A Page" in [docs-artifact-compatibility.md](docs-artifact-compatibility.md)).
  A page that two tabs list is in the first one only, and the report names
  the other tab: the dashboard edits each page at one place in the menu.
- **Page layouts:** a Mintlify `mode` becomes the Doxa `layout`: `custom`
  is `landing`, and `wide` and `center` are `wide`. On such a page, the
  importer turns the common hand-written HTML into Doxa components
  (`blocks/html-layouts.ts`). A centered `<div>` with an `<h1>` and one or two
  `<p>` becomes a `Hero`, and the last `<span>` of the title becomes its
  accent. A `grid` whose every item has pictures, one heading and text becomes
  a `CardGrid` of `cover` cards, with the most `grid-cols-N` as its columns.
  A light and a dark picture (`dark:hidden`, `hidden dark:block`) become
  `image` and `imageDark`. Any other HTML keeps the plain element rules.
- **Group icons:** a Mintlify group keeps its icon, mapped to a Lucide name
  (`doxaIconName`). The report names an icon that Doxa does not have. Tab
  icons are not shown, because the Doxa section tabs have no icons.
- **Card icons:** a card icon is an icon name, a picture address, or an
  `<svg>` drawing in the page (`icon={<svg …/>}`). A picture becomes
  `iconImage`, and the import copies it, also from a live site. A drawing
  becomes an SVG file (`svgFromJsx`, path `doxa-drawings/icon-N.svg`,
  `ConvertedImage.content`). The import cleans it as any other SVG file.
- **Logo:** an imported logo shows without the site name next to it
  (`branding.logo.showName: false`), as on Mintlify and GitBook. See
  `site-branding.md`, "The Site Name Next to the Logo".
- **From Doxa:** fonts, spacing, the design of the blocks, the sidebar and the
  page layout. Colors and logo come from the source when the repository has
  them.
- **Nothing is silent:** when Doxa cannot copy a block, a link or an image, the
  report names the page and the block.

To change the converter, start from the live page of the old tool, and not from
what looks better. Some rules that are easy to break:

- A callout has a title only when the source has one. Doxa does not write
  "Note" or "Warning" above the text.
- GitBook shows the text of an image that stands alone below the image. The
  import writes it as a caption.
- An image keeps its width, alignment, zoom and theme in the fragment of its
  URL (`#width=240,align=center`). See
  [Docs artifact compatibility](docs-artifact-compatibility.md).
- A link to a file outside the docs folder opens the file on GitHub, as the
  live docs do.
- An HTML tag that no tool knows, such as `<git repo URL>`, stays as text.
  GitBook hides it, so the comparison lists these pages.

## Kinds

- `project`: a signed-in person imports docs into a new project. The first
  version goes live when the import is ready.
- `preview`: a visitor without an account gets a private link for 24 hours.
  A live site, or a public repository.
- `sync`: "Sync again" on a project that an import made.

A preview that a person keeps ("claim") becomes a `project` import.

## Routes

| Route | Who | Answer |
|---|---|---|
| `POST /projects/import` | Session, and the team role of `POST /projects` | 202 with the import |
| `GET /projects/import/:importId` | The person who started it | The import, also when it failed |
| `GET /projects/:projectId/import` | `project.read` | First import, latest sync, `domainLocked` |
| `POST /projects/:projectId/import/sync` | `docs.publish` | 202 with the sync |
| `POST /projects/:projectId/import/url-check` | `docs.publish` | The URL check |
| `POST /projects/:projectId/import/comparison` | `docs.publish` | 202 with the import. The comparison then runs |
| `POST /projects/:projectId/import/accept-missing-urls` | `domains.write` (owner, admin) | The URL check with `acceptedAt` |
| `POST /projects/import/tool-requests` | Session | 204. "Tell me when it is ready" for a tool that is not ready (one row per person and tool) |
| `POST /imports/lookup` | Nobody signed in, limited | What a link points to: the tool, name and page count of a site, or a repository |
| `POST /imports` | Nobody signed in, limited | 202 with the token and the import |
| `GET /imports/:token` | The token | The import |
| `POST /imports/:token/claim` | Token and session | The import, now with a project |

An import problem has its code in `error.details.code`. The plan's project
limit keeps the normal `plan_limit` answer, so the billing dialog opens.

A first import that fails deletes its project, because the project has no
page. The row stays, without a project, and only its person can read it
through `GET /projects/import/:importId`.

## Sources: a live site or a repository

`resolveImportSource` reads a GitHub link without a request: that is a
`repository` import. For the address of a docs site, `lookupDocsSite` opens the
page through the site reader and finds the tool, the name and the page count:
that is a `site` import. `docs_imports.source_kind` holds the kind.

| The page | Answer |
|---|---|
| A GitBook or Mintlify page | A site import |
| A Docusaurus or MkDocs page | `docs_tool_unsupported`, which names the tool and says that it comes later |
| Another page | `docs_tool_unsupported` |
| A bot challenge, a captcha or a robots.txt rule | `docs_site_blocked`: the owner can allow DoxaImporter, or paste the GitHub link |
| Does not open | `docs_site_unreadable` |

- The site import reads what readers see today. A GitBook site gives
  `llms.txt` and one `.md` file a page; a Mintlify page gives its compiled MDX
  and menu in two data templates. The readers rebuild the files of the
  repository from them (`SiteFiles`), so the converter, the report, the
  preview, the comparison and "Sync again" work as for a repository.
  `ConvertInput.pageHrefs` keeps every page at its old URL.
- The API never fetches such an address itself: `site-fetcher.ts` sends every
  request to the `SITE_READER` binding (the Node origin reaches it through the
  edge bridge). Without the binding, a site import fails with
  `docs_site_unreadable`; there is no direct fetch.
- The "commit" of a site import is the SHA-256 of the files and images that
  Doxa read, so an unchanged site reuses its preview.
- `source_repository` holds `host/path` of the docs for a site import, so the
  index and the preview reuse work for both kinds.
- A Mintlify API page names its OpenAPI file in the page data
  (`openApiReferenceData`). The reader keeps the `openapi` line of the page,
  downloads that file from its path below the base path, then the files that
  its `$ref`s name (at most 20, `site/mintlify/api-specs.ts`). The converter
  then makes the endpoint pages as for the repository. Mintlify copies the
  description of the operation into the page data, so the reader leaves it out
  of the page file, as the repository has it. A file that does not download
  keeps the page with the method and the path, and the report says why.
- A webhook (`openapi: "WEBHOOK /plant/webhook"`) comes from the `webhooks`
  of the spec (OpenAPI 3.1). Its page has an `ApiEndpoint` block with the
  method `WEBHOOK`: the example of the body, the security, the body fields and
  the answers. It has no server, no curl example and no `apiMethod`
  frontmatter, so it uses the layout of a text page and shows no "Try it".
  The prerender contract accepts only GET to OPTIONS in `apiMethod`.
- Mintlify writes another host into its sitemap, such as
  `acme.mintlify.dev` for docs at `acme.mintlify.site`. The reader also accepts
  the origin of `<link rel="canonical">` of the page. It takes only the path
  of such an address and opens it on the site that the person named.
- A downloaded image keeps the file name of its address
  (`<folder>/<hash of the address>/bigbend.jpg`), so the stored file is
  `bigbend-<hash>.jpg` and the comparison knows it.
- What the reader could not copy (another language, an AsyncAPI page, a prop
  that is code) goes to `report.skipped`.
- One visitor or person can look up 40 sites in 10 minutes. A process looks
  up 10 at a time.

### Ownership

A repository import needs the GitHub App of the person: it shows that they may
use the repository. A live site has no such proof, so a site import needs
`confirmOwnership: true` ("I own these docs, or I have the right to copy
them") to start a project or to keep a preview, else `ownership_not_confirmed`.
`docs_imports.ownership_confirmed_at` records it. The site publishes on a
`doxa.page` address that search engines do not index
(`hidden_from_search_engines`); a custom domain proves control of the domain,
and its address is indexed as usual.

## The import job

1. **Download.** One request gets the archive of the branch, tag or commit.
   The archive header names the commit. With the GitHub App on the repository,
   Doxa reads through `api.github.com` with a token for that one repository.
   Without it, Doxa reads `codeload.github.com` as a visitor, so a private
   repository is `repository_not_found`. Redirects go only to GitHub hosts,
   and the token never goes to a second host.
2. **Unpack** (`tar-reader.ts`). It uses web streams, so it also runs in the
   local Worker. Links and paths with `..` are left out. All limits are
   checked while the bytes arrive.
3. **Convert.** The Node origin runs the converter in a child process
   (`runJobChild`): 768 MB of heap, 90 seconds, 200 MB of output, no
   environment, no write access. The parent checks the answer again: each page
   address must be a legal one before it becomes a storage path.
4. **Images.** Each image is checked by its bytes. An SVG loses its scripts. A
   PNG or JPEG above 2 MB is compressed. The name ends with a hash of the
   repository path, so a changed image keeps its URL. An image that still does
   not fit goes to `missingImages` in the report.
5. **Site config.** Name, colors, logo, favicon, home page and redirects. A
   logo that Doxa refuses goes to `skipped`.
6. **Publish.** The version tree is written first, then one transaction
   publishes it and ends the import row. The publication kind is `import`.

No storage limit of a plan stops an import.

A new site is hidden from search engines (`docs_sites.hidden_from_search_engines`),
because the old docs are still live. A person changes that in the site
settings.

The docs repository does not become the repository of the project: it often
holds no code. Only the import row has it.

### Runs, leases and retries

The API answers at once and runs the import in `waitUntil`. A process runs one
import at a time, and the others stay `queued`. The import of a signed-in
person goes before the previews that wait. A run holds a lease of 3
minutes and renews it each minute. The 5-minute cron starts a row again when
its lease ended, up to 3 runs. The cron also deletes the project and files of
expired previews, and their rows after 7 more days.

An unknown error is stored as `import_failed` with a general sentence. Its text
goes only to the log.

## Comparison with the live docs

After an import with a `source_site_url`, Doxa compares each page with the same
page of the live docs. A project from a GitHub link gets the address later: the
Import page asks for it.

1. **Address.** The live docs can start in a folder (`acme.com/docs`). Doxa
   tries three pages at each possible start, and takes the first that shows
   docs.
2. **Read.** 16 pages in a step, 6 requests at a time, with two more tries when
   the site answers 429 or 503.
3. **Compare.** The Node origin runs `comparePages` in a child process: 384 MB of
   heap, 60 seconds, no environment, no write access. It compares headings,
   text, code, links, images, videos and embeds, and the order of the headings.
   It does not compare the design.
4. **Pages only on the live site.** The sitemap of the live docs gives them.
5. **Save.** The counts are saved after each step, so the page shows them.

What a reader finds only in a closed tab still counts as present: the live page
holds it in a script or a template. An endpoint page compares less, because the
old tool adds its own playground and examples.

| State | Meaning |
|---|---|
| `source_site_url` set, `comparison` null | Waits for its start |
| `running` | The counts move. After 6 minutes without news it reads as `failed` |
| `ready` | All pages, or a `message` that says why not |
| `failed` | `message` says why. A person can start it again |

- A process runs one comparison at a time. The 5-minute cron starts the ones
  that wait.
- A project compares all pages, for up to 15 minutes. A preview compares the
  first 200 pages.
- Previews of the same version and address share one comparison.
- A comparison never changes a page and never holds back a publish.
- The lists hold 200 pages and 20 differences for each page. The counts stay
  exact.

## Previews

- The token has 32 random bytes. The table holds only its SHA-256 hash.
- The project belongs to the user row `doxa-import-previews`. Nobody can sign
  in to it.
- The version is on the preview channel and is not published. Only the host
  `<slug>--<version>` opens it, and the slug is random.
- A ready preview of the same repository, folder and commit is used again. The
  new visitor gets a new row and a new token, but the same site.
- The limits are in the database: 5 previews an hour for each IP key, and 100
  an hour for everyone. No Wrangler binding is necessary.

A claim needs room in the plan, and the GitHub App on the repository, or for a
site preview the ownership tick. One
transaction moves the project to the person or team, gives it a clean slug,
publishes the version, and turns the row into a `project` import. Other rows of
the same preview expire. The transaction locks the project and then the row, so
the second of two claims gets `import_already_claimed`.

## Sync again

A sync converts the newest commit and merges it file by file. The hashes of the
last import (`file_hashes`) are the base.

| Live file | Repository | Result |
|---|---|---|
| Same as the base | Changed | The new content |
| Same as the base | Removed | Removed |
| Edited in Doxa | Any | Stays. Listed in `keptPages`. |
| Deleted in Doxa | Changed or not | Stays deleted. Listed in `keptPages`. |
| Only in Doxa | - | Stays |
| - | New | Added |

- The base of the next sync is the new conversion, also for a kept page. Thus
  a kept page still counts as edited the next time.
- If the team edited the navigation, it stays. New pages go to the end of the
  default section.
- If the team edited the site settings, they stay. New redirects are added.
- If nothing changed, the sync is `ready` with zero changes and makes no
  version.
- If the team publishes during the sync, the merge runs again, up to 3 times.

A project has one open sync at a time (`docs_imports_open_sync_idx`).

## URL check and the domain lock

The converter lists each address that the old site answered. The check opens
each one on the published version with the rules of the docs renderer: a page
wins over a redirect, `/docs/*` also opens `/*`, and a last slash does not
count. It runs after the first import, after each sync, and when a person asks.
A person can add up to 2,000 old URLs, as paths or full URLs.

While URLs are missing, the custom domain page holds back the DNS record. See
[Custom domain certificates](custom-domain-certificates.md). An owner or admin
can accept the missing URLs. A later check with more missing URLs locks the
domain again.

## Doxabot on an imported site (adopt mode)

Doxabot would rewrite the imported pages, so an imported site starts with
Doxabot off: a generation start, continue or repeat answers
`import_not_adopted`, and pull requests are ignored.

An owner or admin (`generation.run`) turns it on with "Keep docs up to date"
on the Import page or on the notice of the Generations and Doxabot pages:
`POST /projects/:projectId/import/adoption` with `{ changeScope }`. The
adoption is final; `PATCH` on the same route changes the scope later.

| Scope | What Doxabot may change | New pages | Review holds a page back above |
| --- | --- | --- | --- |
| `fix` | Only what the code proves wrong | No | 20% of its blocks changed |
| `fill` (default) | Also missing details and short sections | Yes | 40% |
| `refresh` | Whole sections, as a seeded first run | Yes | Never |

- **Record.** The `adopted_at`, `adopted_by`, `adopted_version_id` and
  `change_scope` columns of the import row of kind `project` (migration
  0059). `ProjectImportState` (`repositories/docs-import-adoptions.ts`) is
  `none`, `not_adopted`, `first_run_pending` (the published version has no
  source tree hash: no Doxabot run is published yet) or `adopted`.
- **Adopt.** It needs a finished import, no running sync and a linked GitHub
  repository (`repository_required`): an imported project starts with none.
  It records the adoption, then starts the first run as the owner. When the
  start fails (billing, pause), the adoption is taken back.
- **First run.** Admission always seeds it from the imported version
  (`seed_version_id`) and asks no confirmation. Pull request previews wait
  (`initial_generation_required`) until a Doxabot run is published.
- **Every run.** The run context carries `adoption: { changeScope }`. The
  container keeps the route of every imported page by page ID, also after a
  move to another section; `fix` drops the pages that the plan adds
  (`applyAdoptedStructure`). Every rewritten page with a baseline is edited
  from its text, never written fresh (`adoptedPageEdits`), and project
  instructions do not reopen pages. With `fix` and `fill` the writer gets the
  page as "IMPORTED PAGE TO KEEP UP TO DATE" and lists each change in the
  `doxa-seed-conflicts` comment. After the writer, `keepImportedBytes` puts
  the old bytes back into every block that is equal in meaning
  (`@doxahq/mdx-runtime/block-merge`).
- **Review.** A removed page starts kept (`imported_page_kept`), and a page
  above the limit of its scope starts on the published version
  (`large_rewrite`). See [Generation reviews](generation-reviews.md).
- **Sync.** "Sync again" is gone after the adoption: `import_adopted`.

## Agents

The MCP tool `import_docs` runs the action `project.import`. It waits up to 20
seconds for the result. After that, `get_import` reads the status and the
report, and later the comparison with the live docs. Both are outside the daily
MCP quota. The lists in the answer have at most 20 entries. See
[MCP server](mcp-server.md).

## Limits

| Limit | Value |
|---|---|
| Docs files (text and images) | 5,000 |
| Unpacked repository | 200 MB |
| One page | 1 MB |
| One JSON or YAML file | 25 MB |
| All text | 64 MB |
| One source image | 20 MB, and 2 MB after compression |
| Entries in each report list | 500. The counts stay exact. |
| Old URLs in one check | 20,000 |
| Imports at a time in one process | 1 |
| Comparisons at a time in one process | 1 |
| One live page | 8 MB, 15 seconds |
| Pages read from a live site | 5,000, and 1,000 for a preview |
| Requests to one site | 4 at a time, with Retry-After up to 10 seconds |

A page or an image above its limit is left out. The others stop the import.

## Analytics

`import_started`, `import_finished`, `import_claimed`,
`import_url_check_finished`, and `project_created` with the source `import`. No
event has a repository name, a path or page text. A visitor has no Doxa user
ID, so a preview records nothing before its claim.

## Table

`docs_imports` (migrations 0056 to 0058) has one row for each import. `status`
is `queued`, `running`, `ready` or `failed`. Migration 0057 adds
`source_site_url` and `comparison`. Migration 0058 adds `source_kind`,
`ownership_confirmed_at` and the table `docs_import_tool_requests`. The first
`ready` row that is not a sync holds the URL check that decides about the
domain.

## Local tests

- `pnpm dev` runs the converter inside the Worker.
  `pnpm dev --api-node` runs it in the child process, as in production.
- The unit tests are in `apps/api/tests/services/docs-import` and
  `apps/api/tests/http/docs-imports.test.ts`.
- `apps/api/tests/repositories/docs-imports.integration.test.ts` needs a real
  Postgres, because claims and limits are SQL rules. Migrate an empty
  database, then set `DOCS_IMPORT_TEST_DATABASE_URL`. The test deletes all
  projects in that database. Without the variable it is skipped.

## Deploy order

1. Migrations 0056, 0057 and 0058.
2. Readers: docs runtime, renderer, dispatcher and prerenderer. They must know
   nested navigation, redirects, the new components and the image options
   before a site uses them.
3. `doxa-site-reader`, before the API edge: the edge binds `SITE_READER`, and
   an upload with a binding to a Worker that does not exist fails.
4. API and MCP.
5. Web.

The only new binding is `SITE_READER` on the API edge and the local API
Worker. The MCP Worker does not need it: its imports run in the API. The API image holds the
converter as `docs-import/converter-child.mjs` and the comparer as
`docs-import/compare-child.mjs`.
