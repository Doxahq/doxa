import { useCallback, useEffect, useRef } from "react";
import { LuFileText } from "react-icons/lu";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { CHAT_REHYPE_PLUGINS } from "@/src/lib/chat-code-highlight";
import { Link } from "@/src/lib/transition";
import type { ChatMessage, MessagePart } from "@/src/components/chat";
import { AgentActivityFooter } from "@/src/components/chat/agent-activity";
import { ChatCodeBlock } from "@/src/components/chat/chat-code-block";
import { useChatContext } from "@/src/components/chat/chat-context";
import { ChatEmptyState } from "@/src/components/chat/chat-empty-state";
import {
  isToolRunning,
  ToolCallDisplay,
} from "@/src/components/chat/tool-call-display";

/**
 * Close any unclosed code fences so react-markdown renders partial
 * code blocks correctly during streaming.
 */
function sanitizeStreamingMarkdown(text: string): string {
  const fences = text.match(/```/g);
  if (fences && fences.length % 2 !== 0) {
    return text + "\n```";
  }
  return text;
}

interface MessageListProps {
  messages: ChatMessage[];
  isLoading: boolean;
  isStreaming: boolean;
  scrollToMsgId: string | null;
  /** Asks a starter question. */
  onAsk: (question: string) => void;
}

/**
 * A path on this docs site. `//host` and `/\host` are other hosts to a
 * browser, so they open as external links, never through the router.
 */
export function isSameSiteHref(href: string | undefined): href is string {
  return href !== undefined && href.startsWith("/") && !href.startsWith("//") && !href.includes("\\");
}

function DocLink({
  href,
  children,
  ...props
}: React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  const isInternal = isSameSiteHref(href);
  if (isInternal && href) {
    return (
      <Link
        href={href}
        className="text-primary underline underline-offset-2 hover:text-primary/80"
        {...props}
      >
        {children}
      </Link>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-primary underline underline-offset-2 hover:text-primary/80"
      {...props}
    >
      {children}
    </a>
  );
}

function LoadingDots() {
  return (
    <div className="flex max-w-[92%] items-center gap-1 rounded-2xl rounded-bl-sm bg-muted px-4 py-3 sm:max-w-[85%]">
      <span className="inline-block h-2 w-2 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:0ms]" />
      <span className="inline-block h-2 w-2 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:150ms]" />
      <span className="inline-block h-2 w-2 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:300ms]" />
    </div>
  );
}

function StreamingCursor() {
  return (
    <span className="streaming-cursor ml-0.5 inline-block h-3.5 w-[2px] translate-y-[2px] rounded-full bg-foreground/70" />
  );
}

const CHAT_DISALLOWED_ELEMENTS = ["img"];

const markdownComponents: Components = {
  a: DocLink,
  // Inline code only: `ChatCodeBlock` draws the code of a fenced block itself.
  code: ({ children }: { children?: React.ReactNode }) => (
    <code className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[0.8125em] font-medium text-primary before:content-none after:content-none">
      {children}
    </code>
  ),
  pre: ChatCodeBlock,
  table: ({ children }: { children?: React.ReactNode }) => (
    <div className="overflow-x-auto rounded-md border border-border/40">
      <table className="w-full">{children}</table>
    </div>
  ),
};

interface TextBubbleProps {
  content: string;
  isStreaming: boolean;
}

function TextBubble({ content, isStreaming }: TextBubbleProps) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[92%] rounded-2xl rounded-bl-sm bg-muted px-4 py-2.5 text-sm sm:max-w-[85%]">
        <div className="chat-prose prose prose-sm max-w-none dark:prose-invert prose-headings:text-sm prose-headings:font-semibold prose-headings:text-foreground prose-p:my-1.5 prose-p:leading-relaxed prose-p:text-foreground/90 prose-a:text-primary prose-blockquote:border-primary/40 prose-blockquote:text-foreground/70 prose-strong:font-semibold prose-strong:text-foreground prose-em:text-foreground/80 prose-code:text-primary prose-ol:my-1.5 prose-ul:my-1.5 prose-li:my-0.5 prose-li:text-foreground/90 prose-th:text-foreground prose-td:text-foreground/80 prose-hr:my-2">
          <Markdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={CHAT_REHYPE_PLUGINS}
            components={markdownComponents}
            // An answer can carry text from pages or the model: no image loads in
            // the reader's browser (a tracking beacon), and raw HTML stays out.
            disallowedElements={CHAT_DISALLOWED_ELEMENTS}
            unwrapDisallowed
            skipHtml
          >
            {isStreaming ? sanitizeStreamingMarkdown(content) : content}
          </Markdown>
          {isStreaming && <StreamingCursor />}
        </div>
      </div>
    </div>
  );
}

/**
 * The footer status while an answer streams, or null when the answer already
 * shows progress: a running tool's card has its own spinner, and streaming
 * text has the cursor. So the reader sees one loading state at a time.
 */
export function agentActivityStatus(
  parts: readonly MessagePart[] | undefined
): string | null {
  if (parts?.some((part) => part.type === "tool" && isToolRunning(part.step))) {
    return null;
  }
  const last = parts?.at(-1);
  if (last?.type === "text" && last.content.length > 0) return null;
  return "Thinking…";
}

export function MessageList({
  messages,
  isLoading,
  isStreaming,
  scrollToMsgId,
  onAsk,
}: MessageListProps) {
  const { isOpen } = useChatContext();
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentEndRef = useRef<HTMLDivElement>(null);
  const streamFollowModeRef = useRef<"follow" | "manual">("follow");
  const isProgrammaticRef = useRef(false);
  const processedScrollId = useRef<string | null>(null);

  const STREAM_FOLLOW_THRESHOLD_PX = 80;

  const getDistanceFromBottom = useCallback((el: HTMLDivElement) => {
    return el.scrollHeight - el.scrollTop - el.clientHeight;
  }, []);

  const scrollToBottomImmediately = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    isProgrammaticRef.current = true;
    el.scrollTop = el.scrollHeight;
    requestAnimationFrame(() => {
      isProgrammaticRef.current = false;
    });
  }, []);

  const handleScroll = useCallback(() => {
    if (isProgrammaticRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = getDistanceFromBottom(el);
    streamFollowModeRef.current =
      distanceFromBottom <= STREAM_FOLLOW_THRESHOLD_PX ? "follow" : "manual";
  }, [getDistanceFromBottom, STREAM_FOLLOW_THRESHOLD_PX]);

  useEffect(() => {
    if (!scrollToMsgId || scrollToMsgId === processedScrollId.current) return;

    processedScrollId.current = scrollToMsgId;
    streamFollowModeRef.current = "follow";

    requestAnimationFrame(() => {
      scrollToBottomImmediately();
    });
  }, [scrollToBottomImmediately, scrollToMsgId]);

  useEffect(() => {
    if (!isStreaming && !isLoading) return;
    if (streamFollowModeRef.current !== "follow") return;

    requestAnimationFrame(() => {
      if (streamFollowModeRef.current === "follow") {
        scrollToBottomImmediately();
      }
    });
  }, [isLoading, isStreaming, messages, scrollToBottomImmediately]);

  useEffect(() => {
    if (!isOpen || messages.length === 0) return;

    streamFollowModeRef.current = "follow";
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        scrollToBottomImmediately();
      });
    });
  }, [isOpen, messages.length, scrollToBottomImmediately]);

  if (messages.length === 0) return <ChatEmptyState onAsk={onAsk} />;

  const lastMsg = messages[messages.length - 1];
  const showLoadingDots = isLoading && !isStreaming && lastMsg?.role === "user";
  const streamingMsgId =
    isStreaming && lastMsg?.role === "assistant" ? lastMsg.id : null;

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="chat-drawer-scroll flex-1 overflow-y-auto overscroll-contain"
    >
      <div className="flex flex-col gap-3 p-4">
        {messages.map((msg) => {
          if (msg.role === "user") {
            return (
              <div
                key={msg.id}
                data-msg-id={msg.id}
                className="flex flex-col items-end gap-1"
              >
                {msg.pageContext && (
                  <div
                    className="flex max-w-[92%] items-center gap-1.5 rounded-md border border-primary/20 bg-primary/5 px-2 py-1 text-xs text-primary sm:max-w-[85%]"
                    title={`Attached page: ${msg.pageContext.title}`}
                  >
                    <LuFileText className="size-3.5 shrink-0" />
                    <span className="min-w-0 truncate">
                      {msg.pageContext.title}
                    </span>
                  </div>
                )}
                <div className="max-w-[92%] rounded-2xl rounded-br-sm bg-primary px-4 py-2 text-sm text-primary-foreground sm:max-w-[85%]">
                  {msg.content}
                </div>
              </div>
            );
          }

          if (msg.role === "assistant") {
            const isCurrentlyStreaming = msg.id === streamingMsgId;
            // Legacy support: messages persisted before parts-refactor.
            const parts: MessagePart[] | undefined =
              msg.parts && msg.parts.length > 0
                ? msg.parts
                : msg.content
                  ? [
                      {
                        type: "text",
                        id: `legacy-${msg.id}`,
                        content: msg.content,
                      },
                    ]
                  : undefined;

            const lastIdx = parts ? parts.length - 1 : -1;
            const agentStatus = isCurrentlyStreaming
              ? agentActivityStatus(parts)
              : null;

            return (
              <div key={msg.id} className="flex flex-col gap-1">
                {parts?.map((part, idx) => {
                  if (part.type === "tool") {
                    return <ToolCallDisplay key={part.id} step={part.step} />;
                  }
                  const isLastPart = idx === lastIdx;
                  return (
                    <TextBubble
                      key={part.id}
                      content={part.content}
                      isStreaming={isCurrentlyStreaming && isLastPart}
                    />
                  );
                })}

                {agentStatus && <AgentActivityFooter status={agentStatus} />}
              </div>
            );
          }

          return null;
        })}
        {showLoadingDots && (
          <div className="flex justify-start">
            <LoadingDots />
          </div>
        )}
        {/* Bottom padding — breathing room below the last message */}
        <div
          className="pointer-events-none min-h-[12vh] shrink-0 select-none sm:min-h-[15vh]"
          aria-hidden="true"
        />
        {/* Scroll anchor */}
        <div ref={contentEndRef} aria-hidden="true" />
      </div>
    </div>
  );
}
