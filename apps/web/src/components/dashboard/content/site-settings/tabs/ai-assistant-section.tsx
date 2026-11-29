import { DOCS_CHAT_SETTINGS_LIMITS as LIMITS } from "@doxahq/contracts/docs-chat"
import { Plus, Trash2 } from "lucide-react"
import { useState } from "react"

import { Select, SettingsSection, SwitchRow, TextArea, TextInput } from "~/components/dashboard/content/site-settings/fields/controls"
import { EntitlementBadge } from "~/components/dashboard/content/site-settings/fields/entitlement-gate"
import { ValidatedField } from "~/components/dashboard/content/site-settings/fields/validated-field"
import { Button } from "~/components/ui/button"
import {
  formatTriggers,
  newChatRule,
  parseTriggers,
  withAssistantText,
  withInstructions,
  withRules,
  withStarterQuestions,
  withSupportField,
  type AiSettings,
  type ChatRule,
} from "~/lib/dashboard/docs-chat-settings"
import { fieldIdForPointer } from "~/lib/dashboard/site-settings-issues"

const CHAT_LOCKED_REASON = "Upgrade to Pro to access chat."

const RULE_ACTIONS = [
  { value: "reply", label: "Reply with this text" },
  { value: "instruct", label: "Tell the assistant" },
] as const

interface AiAssistantSectionProps {
  ai: AiSettings
  /** False when the plan has no docs chat. */
  chatAllowed: boolean
  onChange: (recipe: (current: AiSettings) => AiSettings) => void
}

/**
 * The docs chat settings. They live in the site config of the branch, so a
 * change goes through preview and publish like any other site setting. The
 * monthly spending cap is on the project's AI assistant page, because it is money.
 */
export function AiAssistantSection({ ai, chatAllowed, onChange }: AiAssistantSectionProps) {
  const needsChat = ai.chat ? undefined : "Needs 'Chat with the docs'."
  return (
    <>
      <SettingsSection
        title="AI assistant"
        description="Answers readers' questions from this documentation, with links to the pages it used. Each answer costs credits; an answer the docs do not cover costs nothing."
        actions={<EntitlementBadge locked={!chatAllowed} reason={CHAT_LOCKED_REASON} />}
      >
        <div className="divide-y divide-border">
          <SwitchRow
            id={fieldIdForPointer("/features/ai/chat")}
            title="Chat with the docs"
            description="An assistant that answers questions from this documentation."
            checked={ai.chat}
            disabled={!chatAllowed && !ai.chat}
            onCheckedChange={(chat) => onChange((current) => ({ ...current, chat }))}
          />
          <SwitchRow
            id={fieldIdForPointer("/features/ai/chatWithPage")}
            title="Ask about this page"
            description={needsChat ?? "A page action that starts a chat about the current page."}
            checked={ai.chatWithPage}
            disabled={!ai.chat}
            onCheckedChange={(chatWithPage) => onChange((current) => ({ ...current, chatWithPage }))}
          />
          <SwitchRow
            id={fieldIdForPointer("/features/ai/floatingInput")}
            title="Floating question bar"
            description={needsChat ?? "A question input that stays at the bottom of the page."}
            checked={ai.floatingInput}
            disabled={!ai.chat}
            onCheckedChange={(floatingInput) => onChange((current) => ({ ...current, floatingInput }))}
          />
        </div>
      </SettingsSection>

      {ai.chat && (
        <>
          <AssistantPanelSettings ai={ai} onChange={onChange} />
          <AssistantInstructions ai={ai} onChange={onChange} />
          <ChatRulesSettings ai={ai} onChange={onChange} />
        </>
      )}
    </>
  )
}

type SectionProps = Pick<AiAssistantSectionProps, "ai" | "onChange">

function AssistantPanelSettings({ ai, onChange }: SectionProps) {
  const assistant = ai.assistant ?? {}
  const support = assistant.support ?? {}
  return (
    <SettingsSection title="Chat panel" description="What readers see before they ask, and where they go when the docs do not answer.">
      <div className="space-y-4 py-3">
        <ValidatedField pointer="/features/ai/assistant/name" label="Assistant name" description="Shown at the top of the chat panel.">
          {(control) => (
            <TextInput
              {...control}
              value={assistant.name ?? ""}
              maxLength={LIMITS.assistantNameChars}
              placeholder="Chat with the docs"
              onValueChange={(value) => onChange((current) => withAssistantText(current, "name", value))}
            />
          )}
        </ValidatedField>
        <ValidatedField pointer="/features/ai/assistant/welcomeMessage" label="Welcome message">
          {(control) => (
            <TextArea
              {...control}
              rows={2}
              value={assistant.welcomeMessage ?? ""}
              maxLength={LIMITS.welcomeMessageChars}
              placeholder="Ask anything about the documentation."
              onValueChange={(value) => onChange((current) => withAssistantText(current, "welcomeMessage", value))}
            />
          )}
        </ValidatedField>
        <StarterQuestionsField questions={assistant.starterQuestions ?? []} onChange={onChange} />
        <ValidatedField
          pointer="/features/ai/assistant/support/url"
          label="Support link"
          description="Shown when the docs do not answer. An https URL or a docs path such as /support."
        >
          {(control) => (
            <TextInput
              {...control}
              value={support.url ?? ""}
              placeholder="https://example.com/support"
              onValueChange={(value) => onChange((current) => withSupportField(current, "url", value))}
            />
          )}
        </ValidatedField>
        <ValidatedField pointer="/features/ai/assistant/support/email" label="Support email" description="Used when there is no support link.">
          {(control) => (
            <TextInput
              {...control}
              type="email"
              value={support.email ?? ""}
              placeholder="help@example.com"
              onValueChange={(value) => onChange((current) => withSupportField(current, "email", value))}
            />
          )}
        </ValidatedField>
        <ValidatedField pointer="/features/ai/assistant/support/label" label="Support link text">
          {(control) => (
            <TextInput
              {...control}
              value={support.label ?? ""}
              maxLength={LIMITS.supportLabelChars}
              placeholder="Contact support"
              onValueChange={(value) => onChange((current) => withSupportField(current, "label", value))}
            />
          )}
        </ValidatedField>
      </div>
    </SettingsSection>
  )
}

/**
 * Starter questions keep a local draft, so an empty row stays while a person
 * types; only questions with text are saved.
 */
function StarterQuestionsField({ questions, onChange }: { questions: readonly string[]; onChange: SectionProps["onChange"] }) {
  const [draft, setDraft] = useState<string[]>(() => [...questions])
  const commit = (next: string[]) => {
    setDraft(next)
    onChange((current) => withStarterQuestions(current, next.filter((question) => question.trim())))
  }
  return (
    <ValidatedField
      pointer="/features/ai/assistant/starterQuestions"
      label="Starter questions"
      description={`Up to ${LIMITS.starterQuestions}. A reader clicks one to ask it.`}
      includeNested
    >
      {(control) => (
        <div className="space-y-2">
          {draft.map((question, index) => (
            <div key={index} className="flex items-center gap-2">
              <TextInput
                {...(index === 0 ? control : {})}
                aria-label={`Starter question ${index + 1}`}
                value={question}
                maxLength={LIMITS.starterQuestionChars}
                placeholder="How do I get started?"
                onValueChange={(value) => commit(draft.map((item, at) => (at === index ? value : item)))}
              />
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove starter question ${index + 1}`} onClick={() => commit(draft.filter((_, at) => at !== index))}>
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          {draft.length < LIMITS.starterQuestions && (
            <Button type="button" variant="outline" size="sm" onClick={() => setDraft([...draft, ""])}>
              <Plus className="size-4" />
              Add question
            </Button>
          )}
        </div>
      )}
    </ValidatedField>
  )
}

function AssistantInstructions({ ai, onChange }: SectionProps) {
  const instructions = ai.instructions ?? ""
  return (
    <SettingsSection
      title="Instructions"
      description="How the assistant answers: tone, what to prefer, what to avoid. They add to Doxa's rules and cannot change them. Readers never see them."
    >
      <div className="py-3">
        <ValidatedField
          pointer="/features/ai/instructions"
          label="Instructions"
          description={`${instructions.length.toLocaleString("en-US")} / ${LIMITS.instructionsChars.toLocaleString("en-US")} characters`}
        >
          {(control) => (
            <TextArea
              {...control}
              rows={6}
              value={instructions}
              maxLength={LIMITS.instructionsChars}
              placeholder="Answer in a friendly tone. Prefer TypeScript examples. Send billing questions to /pricing."
              onValueChange={(value) => onChange((current) => withInstructions(current, value))}
            />
          )}
        </ValidatedField>
      </div>
    </SettingsSection>
  )
}

function ChatRulesSettings({ ai, onChange }: SectionProps) {
  const rules = ai.rules ?? []
  const update = (next: readonly ChatRule[]) => onChange((current) => withRules(current, next))
  return (
    <SettingsSection
      title="Trigger rules"
      description="When a question has one of the phrases, the assistant replies with your text (no AI answer, no credits) or follows your instruction."
      actions={
        rules.length < LIMITS.rules ? (
          <Button type="button" variant="outline" size="sm" onClick={() => update([...rules, newChatRule()])}>
            <Plus className="size-4" />
            Add rule
          </Button>
        ) : undefined
      }
    >
      {rules.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">No rules. Add one for questions that need a fixed answer, such as pricing or security.</p>
      ) : (
        <div className="divide-y divide-border">
          {rules.map((rule, index) => (
            <ChatRuleRow
              key={index}
              index={index}
              rule={rule}
              onChange={(next) => update(rules.map((item, at) => (at === index ? next : item)))}
              onRemove={() => update(rules.filter((_, at) => at !== index))}
            />
          ))}
        </div>
      )}
    </SettingsSection>
  )
}

function ChatRuleRow({
  index,
  rule,
  onChange,
  onRemove,
}: {
  index: number
  rule: ChatRule
  onChange: (rule: ChatRule) => void
  onRemove: () => void
}) {
  const pointer = `/features/ai/rules/${index}`
  // The phrases keep their typed text until the field loses focus.
  const [triggers, setTriggers] = useState(() => formatTriggers(rule.triggers))
  return (
    <div className="space-y-3 py-4">
      <div className="flex items-center justify-between">
        <p className="font-mono text-xs tracking-[0.14em] text-muted-foreground uppercase">Rule {index + 1}</p>
        <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
          <Trash2 className="size-4" />
          Remove
        </Button>
      </div>
      <ValidatedField pointer={`${pointer}/triggers`} label="When the question has" description="Phrases, separated by commas. Whole words, any case." includeNested>
        {(control) => (
          <TextInput
            {...control}
            value={triggers}
            placeholder="pricing, refund, cost"
            onValueChange={setTriggers}
            onBlur={() => {
              control.onBlur()
              const parsed = parseTriggers(triggers)
              setTriggers(formatTriggers(parsed))
              onChange({ ...rule, triggers: parsed })
            }}
          />
        )}
      </ValidatedField>
      <ValidatedField pointer={`${pointer}/action`} label="Then">
        {(control) => (
          <Select {...control} value={rule.action} options={RULE_ACTIONS} onValueChange={(action) => onChange({ ...rule, action })} />
        )}
      </ValidatedField>
      <ValidatedField
        pointer={`${pointer}/text`}
        label={rule.action === "reply" ? "Reply" : "Instruction"}
        description={rule.action === "reply" ? "Markdown. Links to docs pages work." : "For example: Link the pricing page and do not quote prices."}
      >
        {(control) => (
          <TextArea {...control} rows={3} value={rule.text} maxLength={LIMITS.ruleTextChars} onValueChange={(text) => onChange({ ...rule, text })} />
        )}
      </ValidatedField>
    </div>
  )
}
