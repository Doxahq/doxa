import type { AssistantMessage, ChatRequest, ChatStreamEvent, Message, Provider } from "@doxahq/agent/core";

/**
 * Test helpers of the docs chat. Never imported by production code.
 */

/** One model turn: text and tool calls, or an error to throw. */
export type ScriptedTurn =
  | { text?: string; calls?: { name: string; args: unknown }[] }
  | { error: Error };

/** A model request without its messages: the settings the provider sends. */
export type RequestSettings = Omit<ChatRequest, "messages" | "abortController">;

/**
 * A provider that plays scripted turns and records what it was sent. It has no
 * TanStack runtime, so the agent runs its plain loop, as in production order.
 */
export function scriptedProvider(turns: ScriptedTurn[]): Provider & { requests: Message[][]; settings: RequestSettings[] } {
  const requests: Message[][] = [];
  const settings: RequestSettings[] = [];
  let turnIndex = 0;
  return {
    requests,
    settings,
    config: { baseUrl: "https://model.test", apiKey: "k", model: "test-model" },
    chat: async () => {
      throw new Error("chat() is not used by the docs chat.");
    },
    async *chatStream(request: ChatRequest): AsyncIterable<ChatStreamEvent> {
      requests.push(request.messages.map((message) => ({ ...message })));
      const { messages: _messages, abortController: _abort, ...sent } = request;
      settings.push(sent);
      const turn = turns[turnIndex++] ?? { text: "Out of script." };
      if ("error" in turn) throw turn.error;
      if (turn.text) yield { type: "text_delta", text: turn.text };
      const toolCalls = (turn.calls ?? []).map((call, index) => ({
        id: `call-${turnIndex}-${index}`,
        type: "function" as const,
        function: { name: call.name, arguments: JSON.stringify(call.args) },
      }));
      for (const [index, call] of toolCalls.entries()) {
        yield { type: "tool_call_start", index, id: call.id, name: call.function.name };
        yield { type: "tool_call_delta", index, arguments: call.function.arguments };
      }
      const message: AssistantMessage = { role: "assistant", content: turn.text ?? null, ...(toolCalls.length ? { toolCalls } : {}) };
      yield { type: "done", message };
    },
  };
}
