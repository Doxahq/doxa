# Docs Chat

## Purpose

The docs chat answers readers' questions on a published docs site, from that site's published documentation only. The site owner pays for each answer with credits. This page describes how a question travels, what limits it passes, and what the owner can set.

## Request Path

1. The chat panel on the docs page sends `POST /__doxa/chat` to its own host, with the content type `application/vnd.doxa.chat+json` (`apps/docs-template/src/lib/chat-transport.ts`).
2. The docs dispatcher answers that path before the renderer (`apps/docs-dispatcher/src/chat-route.ts`). The renderer has no network access, so it cannot call the API itself.
3. The dispatcher calls `DocsChatApi.answer(body, context)` on the API edge through a service binding (`apps/api-edge/src/entrypoints.ts`).
4. The edge sends the question to the origin path `/__docs-chat` with the origin key and the context header (`forwardDocsChat` in `apps/api-edge/src/origin.ts`). The bridge RPC reads whole answers, so the chat uses this path to stream.
5. The Node origin runs the answer and streams server-sent events back (`apps/api/src/runtime/node/docs-chat-handler.ts`, `apps/api/src/services/docs-chat/service.ts`).

The events use the AG-UI names that the chat panel already reads: `TOOL_CALL_START`, `TOOL_CALL_ARGS`, `TOOL_CALL_END`, `TEXT_MESSAGE_*`, `RUN_STARTED`, `RUN_FINISHED` and `RUN_ERROR` (`DocsChatStreamEvent` in `packages/contracts/src/docs-chat.ts`).

## Panel Loading

The chat panel code is about 100 KB gzip with its Markdown parser, so the first page load never includes it (`components/chat/chat-panel.tsx`).

- Answers color code with refractor's common set of 36 languages and 10 more that docs often use (`lib/chat-code-highlight.ts`). Code in another language shows without colors. All of refractor's nearly 300 languages would add about 180 KB gzip.
- If the site has chat on, the code loads after the `load` event, in an idle moment (`useChatPanelPreload`). With data saver or a 2G connection, it loads only when the visitor points at or focuses a chat control (`useChatPanelIntent`).
- After its code loads, the panel opens in the frame of the click, with no Suspense fallback (`preloadableComponent`).
- The panel mounts on its first open and then stays mounted. It slides open and closed, and an answer continues while the panel is closed. A closed panel is `inert`.
- The server never draws the panel, so the HTML of a page, and its cache, do not change. The platform server build still leaves the chat code out.

## Security

- The site comes only from the dispatcher's host resolution. The context (`siteId`, `versionId`, `hostname`, `clientKey`) is made by the dispatcher, carried by a service binding, and passed to the origin under the origin key. No field of the reader's request can name a site.
- Only a public production host gets chat. Private docs, previews and generation snapshots get `chat_off`, and private docs never get a chat index.
- The dispatcher requires `sec-fetch-site: same-origin`, a matching `Origin`, and the custom content type, so another site in the reader's browser cannot post a question.
- The public API host answers 404 for `/__docs-chat`, and the origin drops the context header from every public request (`EDGE_ONLY_HEADERS`).
- The model reads published content only through two tools: `search_docs` (the site's chat index) and `read_page` (pages of the version's manifest).
- Docs text, page titles (also in the system prompt's page list), the conversation history and the reader's question are wrapped in escaped data blocks (`untrusted.ts`). The escape also covers full-width and small look-alike brackets. The browser sends the history, so a forged earlier turn stays data. The site name is one plain line without markup.
- The reader sees only fixed tool summaries ("Found 3 pages", "Read 1 page"). The model's tool arguments and page text never reach the panel.
- Search hits name only pages of the live manifest, also while the previous version's index still serves.
- The chat panel renders no image and no raw HTML (`disallowedElements`, `skipHtml`), so no answer, rule reply or page text can load a tracking image. A link opens through the router only for a path on this site; `//host` and `/\host` open as external links. Support URLs with a backslash, a space or a control character are refused.
- The model never writes answer text directly. It calls `submit_answer`, and the server accepts an answer only when every citation names a page that the model found in this answer. A reader sees only an accepted answer or a fixed text.
- A citation keeps its anchor only when the cited page has that heading. The server reads the page if it has not read it yet, and the link then uses the heading's id on the rendered page. Any other anchor is dropped, so a link never points to a section that does not exist (`DocsChatEvidence.headingId`).
  - The API gets the heading ids with the renderer's own parser (`renderedHeadings` in `apps/api/src/services/docs-chat/content.ts`).
  - A search result's anchor drops non-Latin letters (`#instalao`), but the page keeps them (`#instalação`). The chat accepts both and links to the page's id.
- The owner's instructions and rules reach only the API. Route data and the client site config never carry them (`toClientSiteConfig`, `publicDocsFeatureConfigSchema`). The `ClientSiteConfig` type has no such fields, and `clientSiteConfigSchema` refuses a config that has them (`OWNER_ONLY_AI_FIELDS`).
- A fallback text never tells a reader about the owner's credits: every billing state shows the same text.
- The page's theme hash covers only the public config, so the owner's instructions cannot be guessed offline from it.
- The dashboard's "Copy agent prompt" puts the reader's question, cleaned and cut to 300 characters, in a fenced data block, and limits the agent to docs pages on a new branch.
- Page parsing is linear on any input (frontmatter line scan, headings of at most 300 characters), so a crafted page cannot block the shared API.
- Provider error messages never reach a reader or a log: only the error class.

## Answer

The engine is `packages/docs-chat` (`runDocsChat`):

1. If an owner rule with the action `reply` matches the question, its text is the answer. No model call runs, and nothing is charged.
2. The server searches the question and reads the reader's current page, in parallel, before the first model call.
3. The model (`DOCS_CHAT_MODEL`, default `claude-haiku-5-5`, prompt caching on) answers in at most 4 turns. It can search again with rewritten keywords and read one section of a page.
4. The answer stops at the first accepted `submit_answer`, at 4 turns, at a model cost of $0.05, or after 90 seconds.

Search is keyword full text in Typesense. The chat never uses MiniSearch. See "The Docs Chat Index" in `docs-search.md`.

## Limits and Billing

Every question passes these limits in order. A refused question gets search results with no AI answer (a fallback), and costs nothing.

| Limit | Where | Value |
|---|---|---|
| Questions per client | Dispatcher (`DOCS_CHAT_CLIENT`) | 10 per minute |
| Questions per site | Dispatcher (`DOCS_CHAT_SITE`) | 300 per minute |
| Credits per site per day | API (`perSiteDailyCapCredits`) | 1,000 (200 answers) |
| Model runs per site per day | API (`DOCS_CHAT_SITE_DAILY_MODEL_RUNS`) | 1,000, answered or not. Never given back |
| Credits per project per month | API (`docs_chat_settings`) | Set by the owner. Default 2,000 |
| Plan and credits | Billing meter (`docs_chat.answer`) | Pro and Enterprise. Not Free |

- An answer that the docs fully support (scope `supported`) costs 5 credits (flat). These cost 0:
  - a partial answer (scope `partial`: the docs answer only part of the question), decided 2026-11-29
  - an answer the docs do not support, a rule reply, a fallback and an error
- The meter settles a partial answer with the outcome `partial` (`billingOutcomeOf` in `apps/api/src/services/docs-chat/billing.ts`). `defineCatalog` refuses a chat price without a charge rule for each outcome in `DOCS_CHAT_OUTCOMES`.
- Admission reserves the answer's price against both caps in one transaction, under an advisory lock for each project, so questions that arrive together cannot pass a cap. Recording the answer settles the difference: a partial answer and an answer the docs do not support give the reservation back.
- The caps count the price of every answered question, also when `BILLING_ENFORCEMENT` is not `on` or the meter charged nothing, so they bound the model cost in every case.
- Only people with `billing.manage` change the monthly cap.

## Owner Settings

The settings that change answers are in the site config of each branch (`features.ai`), so they go through preview and publish:

- `chat`, `chatWithPage`, `floatingInput`: where the chat shows.
- `assistant`: the name, the welcome message, up to 4 starter questions, and a support URL or email. Public.
- `instructions`: up to 4,000 characters. They add to the rules and cannot change them. Owner-only.
- `rules`: up to 20. Each has trigger phrases (whole words, any case) and an action: `reply` with fixed text, or `instruct` the model. Owner-only.

The monthly cap is in the database (`docs_chat_settings`), because it is about money.

## Logs and the AI Assistant Page

- Each question gets one answer id (a UUID) when it arrives. The id is the billing subject, the usage settlement key and the log message id.
- `docs_chat_usage_daily` counts questions and credits per site and day. It is always on.
- `docs_chat_conversations` and `docs_chat_messages` store questions and answers only when `DOCS_CHAT_LOG_QUESTIONS=true`. A visitor is a keyed hash (`DOCS_CHAT_VISITOR_KEY`), never an address. A conversation is keyed by site, the page's conversation id and the visitor, so a reader who reuses another reader's id gets a conversation of their own.
- If the usage write or the log write fails, the API tries it 2 more times (after 100 ms and 500 ms). Both writes are idempotent by the answer id, so a new try is safe also when the database committed the first try and only its reply was lost:
  - The usage write adds the answer id to `docs_chat_usage_settlements` and the counts in one transaction. It adds nothing when the id is already there.
  - The log write stores the message with the answer id as its id, and does nothing when that message exists. A question without a conversation id gets the conversation key `single-<answer id>`, so a new try finds the same conversation.
- If all 3 tries of the usage write fail, the error line `docs_chat_usage_failed` has every field of the record, so the counters can be put right by hand. If all 3 tries of the log write fail, the warning `docs_chat_log_failed` names the site.
- Each question is deleted 180 days after it was asked, whatever its conversation (`purgeDocsChatQuestions`, hourly). A conversation goes when its last question goes. A settlement key is deleted after 1 day (`purgeDocsChatUsageSettlements`, hourly), because a new try comes within seconds.
- The project's AI assistant page (sidebar: AI assistant, route `/dashboard/projects/$projectId/chat`) shows the month's usage, the cap, the content gaps (questions the docs did not answer, grouped) and recent questions. The questions come in pages keyed on (`created_at`, `id`). The `before` cursor is the id of the last question, so no question is skipped when several share one time. It links to Site settings › AI assistant, and that page links back. A gap can be copied as a prompt for an agent connected over MCP (`write_guide`).

## Configuration

| Variable | Where | Meaning |
|---|---|---|
| `DOCS_CHAT_ENABLED` | API origin | `true` answers questions. Anything else: `chat_off` |
| `SEARCH_TYPESENSE_SEARCH_KEY` | API origin secret | Search-only key for the chat. Without it, chat answers with a fallback |
| `DOCS_CHAT_MODEL` | API origin | The model. Default `claude-haiku-5-5` |
| `DOCS_CHAT_LOG_QUESTIONS` | API origin | `true` stores questions for 180 days. Turn it on only after the updated Privacy Policy is live |
| `DOCS_CHAT_VISITOR_KEY` | API origin secret | 32+ characters. Key of the visitor hash |
| `ANTHROPIC_API_KEY` | API origin, local only | The model key when no token broker is set up |

The dispatcher needs the `DOCS_CHAT` service binding (entrypoint `DocsChatApi` of `doxa-api-production`) and the two rate-limit bindings in `apps/docs-dispatcher/wrangler.json`.

### Local Development

`pnpm dev` does not run the dispatcher. The renderer on `:3002` sends
`/__doxa/chat` to a local chat gateway on `127.0.0.1:8793`
(`apps/docs-dispatcher/dev/chat-gateway.ts`). The gateway runs the real chat
route. It calls `DocsChatApi` of the local `doxa-api` and `RuntimeSourceApi` of
the local docs runtime. It resolves the host over the API's
`/internal/docs-hosts/:host` route, as the local docs runtime does. The
renderer gets `DOXA_PLATFORM_CHAT` in `pnpm dev`, so its chat panel never calls
the template's own chat (which needs `AI_API_KEY`).

For answers on a local site, set these in `apps/api/.dev.vars`:

1. `DOCS_CHAT_ENABLED=true`.
2. `ANTHROPIC_API_KEY`.
3. `SEARCH_TYPESENSE_ENABLED=true`, `SEARCH_TYPESENSE_HOST`,
   `SEARCH_TYPESENSE_WRITE_KEY` and `SEARCH_TYPESENSE_SEARCH_KEY` (see
   [Typesense](../development.md#typesense)). Then publish the site again, so that the
   index worker builds its chat index.

The site's account must be on a plan with chat, or `BILLING_ENFORCEMENT` must
not be `on`.

## Release Order

1. Run migration `0054_docs_chat`. It also replaces the billing check `credit_reservations_markup_positive` with `credit_reservations_markup_valid`: a flat price (the chat answer) has markup 0 and a cap equal to its base. The old check refused every metered chat answer.
2. Deploy the API (origin and edge) with `DOCS_CHAT_ENABLED` unset. The index worker starts to build chat indexes for sites with chat on.
3. Deploy the renderer and the dispatcher. Readers see the chat only on sites that turned it on.
4. Set `SEARCH_TYPESENSE_SEARCH_KEY` and then `DOCS_CHAT_ENABLED=true` on the API.
5. Publish the updated Privacy Policy (it now covers chat questions, 180 days), then set `DOCS_CHAT_VISITOR_KEY` and `DOCS_CHAT_LOG_QUESTIONS=true`.

The route-data schema gained the optional `features.ai.assistant`. Deploy the renderer with or before the docs runtime, as the compatibility contract requires.
