/** The part of a site's features that decides whether chat is offered. */
export interface ChatFeatureFlags {
  ai: { chat: boolean };
}

/**
 * True when the site turns chat on. A published site answers through the
 * docs dispatcher (`/__doxa/chat`); the template's own build answers from its
 * own content. Private docs and previews get no answer from the dispatcher.
 */
export function isChatAvailable(features: ChatFeatureFlags): boolean {
  return features.ai.chat;
}
