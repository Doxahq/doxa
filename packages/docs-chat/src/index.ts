export {
  checkSubmittedAnswer,
  citationTarget,
  docsAnswerCitationSchema,
  docsAnswerScopeSchema,
  formatAnswer,
  markdownLink,
  SUBMIT_ANSWER_TOOL,
  submitAnswerInputSchema,
  type AcceptedAnswer,
  type AnswerCheck,
  type DocsAnswerCitation,
  type DocsAnswerScope,
  type SubmitAnswerInput,
} from "./answer";
export type {
  DocsChatContent,
  DocsChatPage,
  DocsChatPageHeading,
  DocsChatPageRef,
  DocsChatRuleSetting,
  DocsChatSearchHit,
  DocsChatSite,
  DocsChatSupportLink,
} from "./content";
export { HEADING_ANCHOR, headingsByAnchor, readAnchor } from "./anchors";
export { DocsChatEvidence } from "./evidence";
export { DOCS_CHAT_DEFAULT_MODEL, docsChatModelProvider, type DocsChatModelCredentials } from "./model";
export { normalizePagePath } from "./page-path";
export { limitText, pageBody, pageSection } from "./page-text";
export { buildSystemPrompt, buildTurnMessage, formatHistory, formatSearchHits, type DocsChatTurn } from "./prompt";
export { fallbackText, noAnswerText, supportLine } from "./replies";
export { matchRules, type MatchedRules } from "./rules";
export {
  emitAnswerText,
  encodeDocsChatEvent,
  runDocsChat,
  type DocsChatResult,
  type DocsChatRunOptions,
  type DocsChatRunOutcome,
} from "./run";
export { createDocsChatTools, READ_PAGE_TOOL, SEARCH_DOCS_TOOL, toolResultSummary } from "./tools";
export { escapeUntrustedText, UNTRUSTED_TAGS, wrapUntrusted } from "./untrusted";
