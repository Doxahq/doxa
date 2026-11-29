import {
  isRemoteSearchProvider,
  type DocsSearchProvider,
  type DocsSearchRemoteProvider,
} from "@doxahq/contracts/docs-search";
import { resolveSearchProvider, type PlanSearchPolicy } from "@doxahq/contracts/entitlements";

/** The docs chat searches only this provider. Browser search never serves it. */
export const DOCS_CHAT_SEARCH_PROVIDER: DocsSearchRemoteProvider = "typesense";

/**
 * What one published version needs from search:
 * - `searchBox`: what the site's search box serves.
 * - `build`: what the worker builds. A version whose search box uses browser
 *   search still builds a remote index when its chat is on.
 * - `chat`: true when the build serves the docs chat.
 */
export interface DocsSearchTarget {
  searchBox: DocsSearchProvider;
  build: DocsSearchProvider;
  chat: boolean;
}

export interface DocsSearchTargetInput {
  /** False when the production site sits behind an access gate. */
  isPublic: boolean;
  policy: PlanSearchPolicy;
  /** The owner's search box choice. Unset means the plan's default. */
  choice: DocsSearchProvider | undefined;
  /** The owner turned chat on in the published site settings. */
  chatOn: boolean;
  /** True when this deployment can write to the provider. */
  canWrite(provider: DocsSearchRemoteProvider): boolean;
}

/** Private docs: browser search, no remote index, no chat. */
export const PRIVATE_DOCS_SEARCH_TARGET: DocsSearchTarget = { searchBox: "minisearch", build: "minisearch", chat: false };

/**
 * The setting says what the owner wants, and the plan says what is allowed.
 * Private docs never leave our storage, whatever the setting says, so they get
 * neither a remote search box nor chat. Chat needs the plan that allows the
 * remote provider: a free site never gets a remote index for chat.
 */
export function decideSearchTarget(input: DocsSearchTargetInput): DocsSearchTarget {
  if (!input.isPublic) return PRIVATE_DOCS_SEARCH_TARGET;

  const wanted = resolveSearchProvider(input.choice, input.policy);
  const searchBox = isRemoteSearchProvider(wanted) && !input.canWrite(wanted) ? "minisearch" : wanted;
  const chat =
    input.chatOn &&
    input.policy.allowedProviders.includes(DOCS_CHAT_SEARCH_PROVIDER) &&
    input.canWrite(DOCS_CHAT_SEARCH_PROVIDER);

  if (isRemoteSearchProvider(searchBox)) return { searchBox, build: searchBox, chat };
  return { searchBox, build: chat ? DOCS_CHAT_SEARCH_PROVIDER : searchBox, chat };
}
