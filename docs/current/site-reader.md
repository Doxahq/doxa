# Site reader (`doxa-site-reader`)

The docs import reads the pages of a live GitBook or Mintlify site that a person names. The API runs on ECS, and its metadata address returns the credentials of the task role. So the API never opens such an address itself. Every request goes through the `doxa-site-reader` Worker (`apps/site-reader`).

## Shape

- RPC entrypoint `SiteReader` with `readText(urls)` and `readBytes(urls)`. The contract is `SiteReaderRpc` in `packages/docs-import/src/site/fetcher.ts`. The Worker imports only its types.
- No bindings, no database, no route in `wrangler.json`. `workers_dev` and `preview_urls` are off, and `global_fetch_strictly_public` stops a public name that resolves to a private address.
- The fetch handler answers only `GET /.well-known/http-message-signatures-directory`, and only while signing is set. Everything else answers 404.
- Callers: the edge `doxa-api` (binding `SITE_READER`, for the Node origin through the bridge call `SITE_READER.readText`/`readBytes`) and the Worker API config. `doxa-mcp` has no binding: its imports run in the API through `PLATFORM_ACTIONS`.
- Requests ask for HTML first, as a browser does. Mintlify and GitBook answer a request that prefers Markdown with a Markdown copy that lacks the page data. A `.md` or `llms.txt` address sends Markdown anyway.

## Rules

| Rule | Value |
| --- | --- |
| Addresses a call | 16 (`SITE_READER_BATCH`). More throws. |
| Address | `https:` only, no user or password, no port, a public DNS name (letters in the last label, not `localhost`, `.local`, `.internal`, `.test` and the like). An address that fails gets `no_answer` and no request. |
| Redirects | `redirect: "manual"`, at most 5. Each target passes the address rules and robots.txt. |
| Requests at the same time | 4 to one origin, 8 in all, in one call. Results keep the input order. |
| Timeout | 15 s a request, body included. |
| Size | text 8 MB, file 20 MB, all bodies of one call 24 MB. A body is read with a running count and stops at the limit (`too_large`). |
| 429 and 503 | Wait for `Retry-After` (seconds or HTTP date), 1 s and 2 s when it is missing. At most 2 retries. A wait over 10 s ends the read. Then 429 is `blocked`, 503 is `http_error`. |
| Status | 404 and 410 `not_found`, 401 and 403 `blocked`, other non-200 `http_error`. |
| Challenges | `cf-mitigated` or `x-vercel-mitigated`, or a small HTML answer (403, 429, 503, or a 200 under 64 KB) with a challenge title, challenge script, or a captcha widget on a page with almost no text: `blocked`. Text and code samples never count. |
| robots.txt | RFC 9309. Read once per origin, kept 10 minutes in isolate memory (at most 500 origins). Group `DoxaImporter`, else `*`. Longest match wins, allow wins a tie, `*` and `$`. 4xx allows all. 5xx, 429 or no answer allows nothing (`robots`). The first 500 KB count. |
| Headers | `user-agent: DoxaImporter/1.0 (+https://doxa.so/importer)` and an `accept` for text or images. Never a cookie, a credential or a body. |

The 24 MB call limit keeps one call's results in one RPC message and in the isolate's memory. It is larger than one file, so `too_large` in a call of one address always means the item limit. A caller that gets `too_large` in a larger call can ask for that address alone.

## Web Bot Auth

When both secrets are set, every request is signed as Cloudflare documents it (RFC 9421): `Signature-Agent: "<agent>"`, `Signature-Input: sig1=("@authority" "signature-agent");created;expires (60 s);keyid=<JWK thumbprint>;alg="ed25519";nonce;tag="web-bot-auth"`, and `Signature`. Without both, or with a value that is not valid, the reader sends unsigned requests and logs one warning. It never fails because of the key.

- `WEB_BOT_AUTH_PRIVATE_KEY`: an Ed25519 private key as a JWK in JSON (`kty` `OKP`, `crv` `Ed25519`, `x`, `d`). The Worker checks that `x` belongs to `d`.
- `WEB_BOT_AUTH_SIGNATURE_AGENT`: the https origin of the key directory, for example `https://doxa.so`.

The directory answer is the public JWK Set, with `content-type: application/http-message-signatures-directory+json`, a signature over `("@authority";req)` with `tag="http-message-signatures-directory"` that lives 1 hour, and `cache-control: public, max-age=300`.

## Local development

`pnpm dev` starts the Worker (`pnpm --filter @doxahq/site-reader dev`, `127.0.0.1:8794`, inspector 9237). The local API, or the edge with `--api-node`, finds it through the Wrangler dev registry. Without it, the import reads no site.

## Production steps

Do these steps only with the owner's approval. Each one changes production.

1. Deploy `doxa-site-reader` before the next API release. The edge binds it in production, and an upload with a binding to a Worker that does not exist fails. The release list (`scripts/deploy/lib/release/services.mjs`, tier 1) has it, and a first stage of a new Worker deploys it live. The deploy script has no step for it yet: add `stageStep("site-reader", "the site reader")` after `try-proxy` in `scripts/deploy/deploy-production.mjs`, and `--step site-reader` to `doxa-ops/.github/workflows/deploy-production.yml`, in the same change. The workflow's order check fails when the two lists differ.
2. Make a key: generate an Ed25519 key pair, and keep the private JWK only in the Worker secrets (`wrangler secret put WEB_BOT_AUTH_PRIVATE_KEY` and `WEB_BOT_AUTH_SIGNATURE_AGENT` on `doxa-site-reader`).
3. Add the route for the key directory: `doxa.so/.well-known/http-message-signatures-directory` to `doxa-site-reader` (a route, not a custom domain). Exclude that path from challenges and Bot Fight Mode on the `doxa.so` zone. Check it with the `http-signature-directory` CLI.
4. Publish the page `https://doxa.so/importer`, which the `User-Agent` names. It says what the importer reads, that it obeys robots.txt (`User-agent: DoxaImporter`), and how to report a problem.
5. Ask Cloudflare to verify the bot: dashboard, BotBase, Submission form, Identity attestation method Web Bot Auth, Signature URL `https://doxa.so/.well-known/http-message-signatures-directory`. A new key can take up to a day.
6. Test a signed request against `https://crawltest.com/cdn-cgi/web-bot-auth`: 401 means the format is right and the key is unknown, 200 means the key is verified.
