import { LuMessagesSquare } from "react-icons/lu";

import { Button } from "@/src/components/ui/button";
import { useChatContext } from "@/src/components/chat/chat-context";
import { useChatPanelIntent } from "@/src/components/chat/chat-panel";

export function ChatButton() {
  const { isOpen, requestChatInputFocus, setOpen } = useChatContext();
  const preloadChatPanel = useChatPanelIntent();

  return (
    <Button
      variant="outline"
      size="icon"
      onPointerEnter={preloadChatPanel}
      onFocus={preloadChatPanel}
      onClick={() => {
        const nextOpen = !isOpen;
        setOpen(nextOpen);
        if (nextOpen) requestChatInputFocus();
      }}
      className="h-9 w-9 cursor-pointer"
      aria-label="Chat with docs"
    >
      <LuMessagesSquare className="h-[1.1rem] w-[1.1rem]" />
    </Button>
  );
}
