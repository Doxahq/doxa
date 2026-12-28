import type { ComponentPropsWithoutRef } from "react"
import { CircleCheck, Github, Globe, Loader2 } from "lucide-react"

import type { ImportLookupState } from "~/lib/docs-import/use-import-lookup"

/**
 * The one large field of the import dialog. The icon at the start says what
 * to paste (a docs address or a GitHub link), and the end shows the lookup:
 * a spinner while Doxa looks, a check when it found the docs.
 */
export function ImportAddressField({
  kind,
  lookup,
  ...input
}: {
  kind: "site" | "repository"
  lookup: ImportLookupState
} & Omit<ComponentPropsWithoutRef<"input">, "type" | "className">) {
  const Icon = kind === "site" ? Globe : Github
  return (
    <div className="flex h-14 items-center gap-2.5 rounded-lg border border-input bg-input-background pr-3.5 pl-4 transition-colors focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/20 has-[input[aria-invalid=true]]:border-destructive">
      <Icon aria-hidden="true" strokeWidth={1.75} className="size-[18px] shrink-0 text-label" />
      <input
        type="text"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
        {...input}
      />
      {lookup.status === "loading" ? (
        <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin text-label" />
      ) : lookup.status === "found" ? (
        <CircleCheck aria-hidden="true" strokeWidth={1.75} className="size-[18px] shrink-0 text-success" />
      ) : null}
    </div>
  )
}
