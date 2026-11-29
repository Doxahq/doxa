import { useSiteConfig } from "@/src/site-config/site-config-context";

const DEFAULT_WELCOME =
  "Ask anything about the documentation and get answers with links to the pages they come from.";

/**
 * The panel before the first question: the owner's assistant name, welcome
 * message and starter questions. Without settings it shows a neutral welcome
 * and no starters, so no site shows another product's example questions.
 */
export function ChatEmptyState({ onAsk }: { onAsk: (question: string) => void }) {
  const { features } = useSiteConfig();
  const assistant = features.ai.assistant;
  const starters = assistant?.starterQuestions ?? [];

  return (
    <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-6 text-center">
      <p className="mb-3 text-sm font-medium text-foreground">
        {assistant?.name ?? "Chat with the docs"}
      </p>
      <p className="mb-4 text-xs text-muted-foreground">
        {assistant?.welcomeMessage ?? DEFAULT_WELCOME}
      </p>
      {starters.length > 0 && (
        <div className="flex w-full max-w-sm flex-col gap-2">
          {starters.map((question) => (
            <button
              key={question}
              type="button"
              onClick={() => onAsk(question)}
              className="rounded-md border px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted"
            >
              {question}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
