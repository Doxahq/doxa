import {
  DEFAULT_DOCS_IMPORT_CHANGE_SCOPE,
  docsImportChangeScopeSchema,
  type DocsImportChangeScope,
} from "@doxahq/contracts/docs-import"

/** The words of one choice of the adopt dialog. The name says what Doxabot does, not a level. */
interface AdoptOptionCopy {
  name: string
  description: string
}

export interface AdoptOption extends AdoptOptionCopy {
  scope: DocsImportChangeScope
}

const ADOPT_OPTION_COPY = {
  fix: {
    name: "Only fix mistakes",
    description: "Changes a sentence only when your code shows that it is wrong. Everything else stays word for word.",
  },
  fill: {
    name: "Fix and fill gaps",
    description: "Also adds missing details, and new pages for code that your docs do not cover yet.",
  },
  refresh: {
    name: "Refresh to match the code",
    description: "Can rewrite whole sections so each page matches your code today. Good when your docs are far behind.",
  },
} satisfies Record<DocsImportChangeScope, AdoptOptionCopy>

/** The three answers to "How much can Doxabot change?", from the most careful one. */
export const ADOPT_OPTIONS: readonly AdoptOption[] = docsImportChangeScopeSchema.options.map((scope) => ({
  scope,
  ...ADOPT_OPTION_COPY[scope],
}))

export const RECOMMENDED_ADOPT_SCOPE: DocsImportChangeScope = DEFAULT_DOCS_IMPORT_CHANGE_SCOPE

/** The name of a scope, for the line that shows the current choice. */
export function adoptOptionName(scope: DocsImportChangeScope): string {
  return ADOPT_OPTION_COPY[scope].name
}
