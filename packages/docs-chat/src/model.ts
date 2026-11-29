import { modelProvider, type Provider } from "@doxahq/agent/core";

/** The default model of the docs chat: fast and cheap, with prompt caching. */
export const DOCS_CHAT_DEFAULT_MODEL = "claude-haiku-5-5";

/** One of the two: a short-lived token (production) or an API key (local development). */
export type DocsChatModelCredentials = { authToken: string } | { apiKey: string };

/** The Anthropic provider of the docs chat. The agent core adds prompt caching and list-price cost. */
export function docsChatModelProvider(credentials: DocsChatModelCredentials, model: string = DOCS_CHAT_DEFAULT_MODEL): Provider {
  return modelProvider({ provider: "anthropic", model, ...credentials });
}
