import { stream, type Provider, type StreamEvent } from "@doxahq/agent/core";
import {
  DOCS_CHAT_LIMITS,
  type DocsChatMessage,
  type DocsChatStreamEvent,
  type DocsChatVisibleTool,
} from "@doxahq/contracts/docs-chat";

import { SUBMIT_ANSWER_TOOL, type AcceptedAnswer, type DocsAnswerCitation, type DocsAnswerScope } from "./answer";
import type { DocsChatContent, DocsChatPage, DocsChatSearchHit, DocsChatSite } from "./content";
import { createCostGuard, type ModelCostSink } from "./cost-guard";
import { DocsChatEvidence } from "./evidence";
import { normalizePagePath } from "./page-path";
import { buildSystemPrompt, buildTurnMessage } from "./prompt";
import { fallbackText, noAnswerText } from "./replies";
import { matchRules } from "./rules";
import { createDocsChatTools, READ_PAGE_TOOL, SEARCH_DOCS_TOOL, searchForEvidence, toolResultSummary, type DocsChatToolContext } from "./tools";

export interface DocsChatRunOptions {
  provider: Provider;
  content: DocsChatContent;
  site: DocsChatSite;
  /** The reader's request, already parsed. The last message is the question. */
  messages: readonly DocsChatMessage[];
  signal: AbortSignal;
  emit: (event: DocsChatStreamEvent) => void;
  /** The cost of one model call, as the provider's usage says. `stop` ends the answer. */
  onModelCost?: ModelCostSink;
  /** Defaults to `DOCS_CHAT_LIMITS.modelCostUsd`. */
  maxModelCostUsd?: number;
  maxResponseTokens?: number;
  /** Makes run and message ids. Tests pass a fixed one. */
  createId?: () => string;
}

export type DocsChatRunOutcome = "answered" | "no_answer" | "failed";

export interface DocsChatResult {
  outcome: DocsChatRunOutcome;
  /** True when an owner rule answered: no model call ran, so nothing is charged. */
  ruleReply: boolean;
  scope?: DocsAnswerScope;
  /** The text that the reader saw. */
  answer: string;
  citations: DocsAnswerCitation[];
  modelCostUsd: number;
  /** True when the answer stopped at the cost limit or the meter's stop. */
  stoppedForCost: boolean;
  /** The class name of a failure. Never the provider's message. */
  error?: string;
}

const VISIBLE_TOOLS: ReadonlySet<string> = new Set<DocsChatVisibleTool>([SEARCH_DOCS_TOOL, READ_PAGE_TOOL]);

/**
 * Answers one question. Events go to `emit` as they happen; the result comes
 * when the answer ends. The model's own prose never reaches the reader: only
 * an answer that passes the check, or a fixed no-answer text.
 */
export async function runDocsChat(options: DocsChatRunOptions): Promise<DocsChatResult> {
  const createId = options.createId ?? (() => crypto.randomUUID());
  const runId = createId();
  const { emit, site } = options;
  const last = options.messages.at(-1);
  if (!last || last.role !== "user") throw new Error("The last message must be a question.");
  const question = last.content;

  emit({ type: "RUN_STARTED", runId });

  const rules = matchRules(question, site.rules);
  if (rules.reply) {
    return finish({ outcome: "answered", ruleReply: true, answer: rules.reply.text, citations: [], modelCostUsd: 0, stoppedForCost: false });
  }

  const abort = new AbortController();
  const stopOnCallerAbort = () => abort.abort(options.signal.reason);
  options.signal.addEventListener("abort", stopOnCallerAbort, { once: true });

  const evidence = new DocsChatEvidence();
  const hits: DocsChatSearchHit[] = [];
  // A holder, not a plain variable: a tool sets it from inside the loop.
  const slot: { accepted: AcceptedAnswer | null } = { accepted: null };
  const tools: DocsChatToolContext = {
    content: options.content,
    evidence,
    signal: abort.signal,
    noAnswerText: () => noAnswerText(site, hits),
    onAccepted: (answer) => {
      slot.accepted ??= answer;
    },
    onHits: (found) => hits.push(...found),
  };
  const cost = createCostGuard(options.maxModelCostUsd ?? DOCS_CHAT_LIMITS.modelCostUsd, options.onModelCost, () => abort.abort());

  try {
    const { prefetched, currentPage } = await prefetch(tools, question, last.pageContext?.href, emit, createId);
    const events = stream(
      {
        provider: options.provider,
        systemPrompt: buildSystemPrompt(site),
        tools: createDocsChatTools(tools),
        maxSteps: DOCS_CHAT_LIMITS.modelSteps,
        maxTokens: options.maxResponseTokens ?? 2_048,
        // No temperature: the Claude 5 models refuse it (400, "`temperature`
        // is deprecated for this model").
        abortController: abort,
        modelCallTimeoutMs: 30_000,
        modelCallMaxDurationMs: 60_000,
        usageContext: { operation: "docs_chat" },
        onUsage: cost.record,
      },
      buildTurnMessage({
        question,
        history: options.messages.slice(0, -1),
        currentPage,
        prefetched,
        ruleInstructions: rules.instructions,
      }),
    );
    const relay = createToolRelay(emit);
    for await (const event of events) {
      relay.handle(event);
      if (slot.accepted) break;
    }
  } catch (error) {
    if (!slot.accepted && !cost.stopped && !options.signal.aborted) {
      return finish({
        outcome: "failed",
        ruleReply: false,
        answer: fallbackText(site, "model_unavailable", hits),
        citations: [],
        modelCostUsd: cost.totalUsd,
        stoppedForCost: false,
        error: error instanceof Error ? error.name : "UnknownError",
      });
    }
  } finally {
    abort.abort();
    options.signal.removeEventListener("abort", stopOnCallerAbort);
  }

  const answer = slot.accepted;
  if (answer && answer.scope !== "unsupported") {
    return finish({
      outcome: "answered",
      ruleReply: false,
      scope: answer.scope,
      answer: answer.text,
      citations: answer.citations,
      modelCostUsd: cost.totalUsd,
      stoppedForCost: false,
    });
  }
  return finish({
    outcome: "no_answer",
    ruleReply: false,
    ...(answer ? { scope: answer.scope } : {}),
    answer: noAnswerText(site, hits),
    citations: [],
    modelCostUsd: cost.totalUsd,
    stoppedForCost: cost.stopped,
  });

  function finish(result: DocsChatResult): DocsChatResult {
    emitAnswerText(emit, createId(), result.answer);
    emit({ type: "RUN_FINISHED", runId, outcome: result.outcome });
    return result;
  }
}

/**
 * Searches the question and reads the reader's current page, in parallel,
 * before the first model call. The reader sees it as one search step.
 */
async function prefetch(
  tools: DocsChatToolContext,
  question: string,
  pageHref: string | undefined,
  emit: DocsChatRunOptions["emit"],
  createId: () => string,
): Promise<{ prefetched: DocsChatSearchHit[]; currentPage: DocsChatPage | null }> {
  const toolCallId = createId();
  const query = question.replace(/\s+/g, " ").trim().slice(0, 200);
  emit({ type: "TOOL_CALL_START", toolCallId, toolName: SEARCH_DOCS_TOOL });
  emit({ type: "TOOL_CALL_ARGS", toolCallId, delta: JSON.stringify({ query }) });

  const pagePath = pageHref ? normalizePagePath(pageHref) : null;
  const [prefetched, currentPage] = await Promise.all([
    searchForEvidence(tools, query, DOCS_CHAT_LIMITS.prefetchResults).catch((): DocsChatSearchHit[] => []),
    pagePath ? tools.content.readPage(pagePath, tools.signal).catch(() => null) : Promise.resolve(null),
  ]);
  if (currentPage) tools.evidence.addPage(currentPage);

  const summary = prefetched.length === 0 ? "No pages found" : `Found ${prefetched.length} pages`;
  emit({ type: "TOOL_CALL_END", toolCallId, toolName: SEARCH_DOCS_TOOL, result: summary });
  return { prefetched, currentPage };
}

/**
 * Passes the model's search and read steps to the reader: the tool name and
 * the fixed summary line. `submit_answer` and any other tool stay hidden.
 */
function createToolRelay(emit: DocsChatRunOptions["emit"]) {
  const visible = new Map<string, DocsChatVisibleTool>();
  return {
    handle(event: StreamEvent): void {
      switch (event.type) {
        case "tool_call_start": {
          if (!VISIBLE_TOOLS.has(event.name)) return;
          const toolName = event.name as DocsChatVisibleTool;
          visible.set(event.id, toolName);
          emit({ type: "TOOL_CALL_START", toolCallId: event.id, toolName });
          return;
        }
        // The model writes tool arguments, and injected page text can steer it:
        // they never reach the reader. The panel shows the tool and its summary.
        case "tool_call_delta":
          return;
        case "tool_result": {
          const toolName = visible.get(event.id);
          if (toolName) emit({ type: "TOOL_CALL_END", toolCallId: event.id, toolName, result: toolResultSummary(event.output) });
          return;
        }
        default:
          return;
      }
    },
  };
}

/** Sends one whole answer text as a message: the only text a reader ever sees. */
export function emitAnswerText(emit: (event: DocsChatStreamEvent) => void, messageId: string, text: string): void {
  emit({ type: "TEXT_MESSAGE_START", messageId, role: "assistant" });
  emit({ type: "TEXT_MESSAGE_CONTENT", messageId, delta: text });
  emit({ type: "TEXT_MESSAGE_END", messageId });
}

/** Encodes one event as a server-sent event. */
export function encodeDocsChatEvent(event: DocsChatStreamEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}
