import { DOCS_CHAT_CONTENT_TYPE, DOCS_CHAT_PATH, type DocsChatRequest } from "@doxahq/contracts/docs-chat";

import { withBasePath } from "@/src/lib/base-path";
import type { ChatRequestMessage } from "@/src/lib/chat-page-context";

/**
 * Sends one chat request and returns the answer's event stream.
 *
 * A published site asks the docs dispatcher (`/__doxa/chat`), which answers
 * from the platform (in `pnpm dev`, a local gateway stands in for it). The
 * template's own build asks its own server function, which reads the
 * template's content. The build flag is a constant, so each build keeps only
 * its own path.
 */
export async function sendChatRequest(
  request: { messages: ChatRequestMessage[]; conversationId?: string },
  signal: AbortSignal
): Promise<Response> {
  if (import.meta.env.DOXA_PLATFORM_CHAT) {
    const body: DocsChatRequest = {
      messages: request.messages.map(({ role, content, pageContext }) => ({
        role,
        content,
        ...(role === "user" && pageContext
          ? { pageContext: { href: pageContext.href, title: pageContext.title } }
          : {}),
      })),
      ...(request.conversationId ? { conversationId: request.conversationId } : {}),
    };
    return fetch(withBasePath(DOCS_CHAT_PATH), {
      method: "POST",
      headers: { "content-type": DOCS_CHAT_CONTENT_TYPE },
      body: JSON.stringify(body),
      signal,
      credentials: "omit",
    });
  }
  const { chatWithDocsStream } = await import("@/src/lib/chat-api");
  return (await chatWithDocsStream({ data: { messages: request.messages }, signal })) as Response;
}

/** The message of a refused request: problem JSON (`title`) or the server function's `error`. */
export async function readChatError(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  try {
    const parsed = JSON.parse(text) as { title?: unknown; error?: unknown };
    if (typeof parsed.title === "string") return parsed.title;
    if (typeof parsed.error === "string") return parsed.error;
  } catch {
    // Not JSON.
  }
  return `Request failed with status ${response.status}`;
}
