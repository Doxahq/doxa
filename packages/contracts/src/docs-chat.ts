/**
 * The contract of the docs site chat ("Ask AI" on a published docs site).
 *
 * The docs page, the dispatcher, the API edge and the API origin share this
 * file. It holds no Zod schema, so the docs page can import it with no cost to
 * its bundle. The schemas are in `./docs-chat-schemas`.
 *
 * SECURITY: `DocsChatContext` is made by the dispatcher from the resolved
 * host. No field of the reader's request can name a site, a version or a
 * project, so a reader can only ask the site that served the page.
 */

/** The dispatcher answers this path before the renderer. */
export const DOCS_CHAT_PATH = "/__doxa/chat";
/** A custom type forces a CORS preflight, and the route answers none. */
export const DOCS_CHAT_CONTENT_TYPE = "application/vnd.doxa.chat+json";
export const DOCS_CHAT_PROBLEM_CONTENT_TYPE = "application/problem+json";

export const DOCS_CHAT_LIMITS = {
  /** The request body, checked before it is parsed. */
  requestBytes: 64 * 1024,
  /** A reader's question. */
  questionChars: 2_000,
  /** An earlier answer sent back as history. */
  answerChars: 8_000,
  /** Messages in one request, questions and answers together. */
  messages: 40,
  /** Earlier turns that reach the model. Older turns are dropped. */
  historyTurns: 10,
  /** Model iterations for one answer. */
  modelSteps: 4,
  /** Search results that the server reads before the first model call. */
  prefetchResults: 6,
  /** Search results for one `search_docs` call. */
  searchResults: 8,
  /** Characters of one `read_page` result. */
  pageChars: 24_000,
  /** Page titles listed in the system prompt. */
  promptPageTitles: 400,
  /** Model cost of one answer, in USD, after which the answer stops. */
  modelCostUsd: 0.05,
  /** The whole answer, from the first byte to the last. */
  totalMs: 90_000,
} as const;

/** Limits of the owner's chat settings in site config (`features.ai`). */
export const DOCS_CHAT_SETTINGS_LIMITS = {
  assistantNameChars: 40,
  welcomeMessageChars: 300,
  starterQuestions: 4,
  starterQuestionChars: 120,
  supportLabelChars: 40,
  instructionsChars: 4_000,
  rules: 20,
  ruleTriggers: 8,
  ruleTriggerChars: 60,
  ruleTextChars: 600,
} as const;

/** What a rule does when one of its trigger phrases is in a question. */
export const DOCS_CHAT_RULE_ACTIONS = ["instruct", "reply"] as const;
export type DocsChatRuleAction = (typeof DOCS_CHAT_RULE_ACTIONS)[number];

/** The page a question was asked from. */
export interface DocsChatPageContext {
  /** The page path on the docs site, for example `/guides/install`. */
  href: string;
  title: string;
}

export interface DocsChatMessage {
  role: "user" | "assistant";
  content: string;
  pageContext?: DocsChatPageContext;
}

/** The body that the docs page sends. */
export interface DocsChatRequest {
  messages: DocsChatMessage[];
  /** Groups the questions of one conversation. A random id made by the page. */
  conversationId?: string;
}

/** What the dispatcher tells the API. The server made all of it. */
export interface DocsChatContext {
  siteId: string;
  /** The version that served the page. */
  versionId: string;
  hostname: string;
  /** The rate-limit key of the client, not a raw address. */
  clientKey: string;
}

export interface DocsChatApiRpc {
  answer(body: ReadableStream<Uint8Array> | null, context: DocsChatContext): Promise<Response>;
}

/** Why the chat answered with search links in place of an AI answer. */
export type DocsChatFallbackReason =
  | "chat_off"
  | "not_in_plan"
  | "credits_exhausted"
  | "site_daily_cap"
  | "project_monthly_cap"
  | "rate_limited"
  | "index_unavailable"
  | "model_unavailable";

export type DocsChatProblemCode =
  | "not_same_origin"
  | "unsupported_media_type"
  | "invalid_request"
  | "body_too_large"
  | "chat_off"
  | "rate_limited";

export interface DocsChatProblem {
  code: DocsChatProblemCode;
  title: string;
  retryAfter?: number;
}

/**
 * The events of the answer stream, as server-sent events. They use the names
 * and fields of the AG-UI events that the docs page already reads, so one
 * chat panel serves the template's own build and published sites.
 */
export type DocsChatStreamEvent =
  | { type: "RUN_STARTED"; runId: string }
  | { type: "TOOL_CALL_START"; toolCallId: string; toolName: DocsChatVisibleTool }
  | { type: "TOOL_CALL_ARGS"; toolCallId: string; delta: string }
  | { type: "TOOL_CALL_END"; toolCallId: string; toolName: DocsChatVisibleTool; result: string }
  | { type: "TEXT_MESSAGE_START"; messageId: string; role: "assistant" }
  | { type: "TEXT_MESSAGE_CONTENT"; messageId: string; delta: string }
  | { type: "TEXT_MESSAGE_END"; messageId: string }
  | { type: "RUN_FINISHED"; runId: string; outcome: DocsChatOutcome; fallback?: DocsChatFallbackReason }
  | { type: "RUN_ERROR"; error: { code: string; message: string } };

/** The tools that a reader sees running. `submit_answer` stays hidden. */
export type DocsChatVisibleTool = "search_docs" | "read_page";

/** How one answer ended. Only `answered` is charged. */
export type DocsChatOutcome = "answered" | "no_answer" | "fallback" | "failed";
