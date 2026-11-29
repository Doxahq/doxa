import { useCallback, useEffect } from "react";
import { useDemoMode } from "@/src/contexts/demo-mode";

import { whenPageIdleAfterLoad } from "@/src/lib/deferred-preload";
import {
  preloadableComponent,
  type PreloadableComponent,
} from "@/src/lib/preloadable-component";
import { prefersLessData } from "@/src/lib/save-data";

type ChatPanel = PreloadableComponent<object>;

// The chat draws only in the browser. On a published site it answers through
// the dispatcher (`/__doxa/chat`), so the platform server build leaves the
// chat code out of the server bundle.
const docsChatPanel: ChatPanel = preloadableComponent(() =>
  import.meta.env.SSR && import.meta.env.DOXA_OMIT_LOCAL_CONTENT_SOURCE
    ? Promise.resolve(NoChat)
    : import("@/src/components/chat").then((module) => module.ChatWithDocs)
);

const demoChatPanel: ChatPanel = preloadableComponent(() =>
  import("@/src/components/chat/demo-chat").then(
    (module) => module.DemoChatWithDocs
  )
);

/** The chat panel of this page: the demo panel in demo mode. */
export function chatPanelFor(isDemoMode: boolean): ChatPanel {
  return isDemoMode ? demoChatPanel : docsChatPanel;
}

/**
 * Loads the chat code after the page loads, in an idle moment, so the panel
 * opens at once. On data saver or 2G it waits for `useChatPanelIntent`.
 */
export function useChatPanelPreload(enabled: boolean): void {
  const isDemoMode = useDemoMode();

  useEffect(() => {
    if (!enabled || prefersLessData()) return;
    let cancelled = false;
    void whenPageIdleAfterLoad().then(() => {
      if (!cancelled) void chatPanelFor(isDemoMode).preload();
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, isDemoMode]);
}

/** A handler for a chat control: the visitor moved to it, so the code loads on any connection. */
export function useChatPanelIntent(): () => void {
  const isDemoMode = useDemoMode();
  return useCallback(() => {
    void chatPanelFor(isDemoMode).preload();
  }, [isDemoMode]);
}

function NoChat() {
  return null;
}
